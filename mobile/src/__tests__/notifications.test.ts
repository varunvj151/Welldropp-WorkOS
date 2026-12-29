import * as notifications from 'expo-notifications';
import { setSessionOwner } from '../services/session';
import { apiRequest } from '../services/api';
import { saveStoredPushToken } from '../services/authStorage';
import { registerForPushNotificationsAsync, resolveNotificationRoute } from '../services/notifications';

jest.mock('expo-device',()=>({isDevice:true}));
jest.mock('expo-constants',()=>({expoConfig:{version:'1.0.1'}}));
jest.mock('expo-notifications',()=>({
  setNotificationHandler:jest.fn(),setNotificationChannelAsync:jest.fn(),
  AndroidImportance:{}, AndroidNotificationVisibility:{},
  getPermissionsAsync:jest.fn(),requestPermissionsAsync:jest.fn(),getDevicePushTokenAsync:jest.fn()
}));
jest.mock('../services/api',()=>({apiRequest:jest.fn()}));
jest.mock('../services/authStorage',()=>({saveStoredPushToken:jest.fn()}));

beforeEach(()=>{
  jest.clearAllMocks();
  setSessionOwner('first');
  (notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({status:'granted'});
});
it('registers a rotated device token only for the current account',async()=>{
  expect(await registerForPushNotificationsAsync('rotated')).toBe('rotated');
  expect(apiRequest).toHaveBeenCalledWith('/notifications/device-tokens',expect.objectContaining({
    method:'POST',body:expect.objectContaining({token:'rotated',tokenType:'fcm'})
  }));
  expect(saveStoredPushToken).toHaveBeenCalledWith('rotated');
});
it('skips registration after denial or an account change during token lookup',async()=>{
  (notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({status:'denied'});
  (notifications.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({status:'denied'});
  expect(await registerForPushNotificationsAsync()).toBeNull();
  (notifications.getDevicePushTokenAsync as jest.Mock).mockImplementation(async()=>{
    setSessionOwner('second');
    return {data:'previous'};
  });
  expect(await registerForPushNotificationsAsync()).toBeNull();
  expect(apiRequest).not.toHaveBeenCalled();
  expect(saveStoredPushToken).not.toHaveBeenCalled();
});
it('maps taps to fixed internal routes for the current role',()=>{
  expect(resolveNotificationRoute({taskId:'https://other.invalid'},'WORKER')).toBe('/notifications');
  expect(resolveNotificationRoute({screen:'announcements'},'WORKER')).toBe('/notifications');
  expect(resolveNotificationRoute({screen:'announcements'},'ADMIN')).toBe('/(admin)/announcements');
  const taskId='abcdef1234567890abcdef12';
  expect(resolveNotificationRoute({taskId},'WORKER')).toBe('/task/'+taskId);
});
