/* FoodLoop — podešavanje Firebase-a (backend u oblaku).
   Dok su polja prazna, FoodLoop radi u LOKALNOM režimu (sve se čuva u pregledaču), isto kao v11.
   Kako popuniti: vidi UPUTSTVO_FIREBASE.md, koraci 1–4.
   Ovi podaci NISU tajni: Firebase ih namjerno šalje u pregledač, a pristup podacima štite pravila iz firestore.rules.
   `self` radi i u stranici i u service worker-u (sw.js), zato ne koristimo `window`. */
self.FOODLOOP_FIREBASE = {
  apiKey: "AIzaSyAJ9QphqxRJyzZCoG2bTncrMKZcdpEzfoE",
  authDomain: "foodloop-4a9c0.firebaseapp.com",
  projectId: "foodloop-4a9c0",
  storageBucket: "foodloop-4a9c0.firebasestorage.app",
  messagingSenderId: "616591822077",
  appId: "1:616591822077:web:3996073c1a45ff78eb4294",
  // Cloud Messaging → Web Push certificates → Key pair (potrebno samo za push notifikacije)
  vapidKey: "BFXic7pcqV-7PAfxT6oTRlKS3yNFMndwzhxULr3Gn5Uo9UQbvQbl8bR0C-3JbRBv8PrxbTTS_YzliXruokuYcjI"
};
