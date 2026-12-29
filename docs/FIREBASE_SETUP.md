# Android messaging verification

Use only Firebase Cloud Messaging on an eligible Spark project. See [Firebase plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Android setup](https://firebase.google.com/docs/cloud-messaging/android/client) and [Admin SDK setup](https://firebase.google.com/docs/admin/setup). Other Firebase services are outside this integration.

* Verify that the authorized Android registration matches the package in mobile/app.config.ts and that the ignored Google services file belongs to that registration. Keep the service account exclusively on the server. Environment names are listed in [deployment readiness](DEPLOYMENT_READINESS.md).
* Verify the Admin SDK identity, project alignment, FCM HTTP v1 access and Android notification permission and channels. A configured client or SDK does not prove delivery. Use an authorized test phone with Google Play services and a native development or approved signed build.
* Register a native FCM token. Test assignment while foregrounded, backgrounded and terminated, notification taps, denied permission, rotation, invalid token removal, offline recovery and account switching. Verify that the previous account gets no further private content after logout or deactivation. Reconcile missed updates from the authenticated inbox. Never put raw credentials or device tokens in test logs.
* Live delivery remains unverified. No Firebase settings or account permissions were changed.
