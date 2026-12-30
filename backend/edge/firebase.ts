import { env } from '../src/config/env';
import type { MulticastMessage } from 'firebase-admin/messaging';

const endpoint = 'https://oauth2.googleapis.com/token';
const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
export const isFirebaseReady = () => Boolean(/^[a-z][a-z0-9-]{4,29}$/.test(env.FIREBASE_PROJECT_ID)
  && env.FIREBASE_CLIENT_EMAIL.endsWith('.iam.gserviceaccount.com')
  && env.FIREBASE_PRIVATE_KEY.includes('BEGIN PRIVATE KEY'));

export async function assertion(email: string, key: string) {
  const iat = Math.floor(Date.now()/1000);
  const unsigned = encode({alg:'RS256',typ:'JWT'}) + '.' + encode({
    iss: email, aud: endpoint, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    iat, exp: iat + 3600
  });
  const der = Buffer.from(key.replace(/\\n/g,'\n').replace(/-----[^-]+-----|\s/g,''),'base64');
  const signingKey = await crypto.subtle.importKey('pkcs8', new Uint8Array(der),
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signingKey,new TextEncoder().encode(unsigned));
  return unsigned + '.' + Buffer.from(sig).toString('base64url');
}

let cached: { bearer: string; until: number } | undefined;
async function authorize() {
  if (cached && cached.until > Date.now()) return cached.bearer;
  const response = await fetch(endpoint, { method:'POST', redirect:'manual', signal:AbortSignal.timeout(8000),
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion:await assertion(env.FIREBASE_CLIENT_EMAIL,env.FIREBASE_PRIVATE_KEY)}) });
  if (!response.ok) throw Error('FCM authentication unavailable');
  const data = await response.json() as {access_token:string; expires_in:number};
  if (!data.access_token || !Number.isFinite(data.expires_in)) throw Error('Invalid OAuth response');
  cached = {bearer:data.access_token,until:Date.now()+1000*(data.expires_in-120)};
  return cached.bearer;
}

export function getFirebaseMessaging() {
  if (!isFirebaseReady()) return null;
  return { async sendEachForMulticast(input: MulticastMessage) {
    let bearer = await authorize();
    const a = input.android, n = a?.notification;
    const android = { priority:a?.priority?.toUpperCase(), ttl: Math.floor((a?.ttl ?? 0)/1000)+'s',
      notification:{ channel_id:n?.channelId, sound:n?.sound, tag:n?.tag, color:n?.color,
        default_vibrate_timings:n?.defaultVibrateTimings,
        notification_priority:n?.priority === 'high' ? 'PRIORITY_HIGH':'PRIORITY_DEFAULT' } };
    const responses = [];
    for (const token of input.tokens) {
      try {
        const send = () => fetch('https://fcm.googleapis.com/v1/projects/'+env.FIREBASE_PROJECT_ID+'/messages:send',{
          method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
          headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
          body:JSON.stringify({message:{token, notification:input.notification, data:input.data, android}})
        });
        let result = await send();
        // Only retry explicit authentication rejection. A timeout may have delivered the push.
        if (result.status === 401) {
          await result.body?.cancel();
          if (cached?.bearer === bearer) cached = undefined;
          bearer = await authorize();
          result = await send();
          if (result.status === 401 && cached?.bearer === bearer) cached = undefined;
        }
        const body = await result.json() as { name?:string; error?:{details?:{errorCode?:string}[]} };
        const gone = result.status === 404 && body.error?.details?.some(d=>d.errorCode==='UNREGISTERED');
        responses.push(result.ok && body.name ? {success:true} :
          {success:false,error:{code:gone?'messaging/registration-token-not-registered':'messaging/send-failed'}});
      } catch { responses.push({success:false,error:{code:'messaging/send-failed'}}); }
    }
    const successCount = responses.filter(r=>r.success).length;
    return {responses,successCount,failureCount:responses.length-successCount};
  }};
}
