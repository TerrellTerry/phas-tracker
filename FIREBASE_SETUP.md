# Firebase Setup Guide

Follow these steps to set up Firebase for real-time sync.

## Step 1: Create a Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click **"Create a project"** (or "Add project")
3. Enter a project name (e.g., "Phasmophobia Tracker")
4. Disable Google Analytics (optional, not needed for this app)
5. Click **"Create project"**

## Step 2: Enable Google Authentication

1. In Firebase Console, go to **Build → Authentication**
2. Click **"Get started"**
3. Go to the **"Sign-in method"** tab
4. Click on **"Google"**
5. Toggle **"Enable"**
6. Select a support email (your email)
7. Click **"Save"**

## Step 3: Create Firestore Database

1. In Firebase Console, go to **Build → Firestore Database**
2. Click **"Create database"**
3. Select **"Start in production mode"**
4. Choose a location closest to your users
5. Click **"Enable"**

## Step 4: Set Up Firestore Security Rules

1. In Firestore, go to the **"Rules"** tab
2. Replace the rules with the following:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Rooms collection
    match /rooms/{roomId} {
      // Anyone authenticated can read room metadata to join
      allow read: if request.auth != null;
      
      // Only authenticated users can create rooms
      allow create: if request.auth != null 
        && request.resource.data.ownerId == request.auth.uid;
      
      // Only owner can update room settings
      allow update: if request.auth != null 
        && resource.data.ownerId == request.auth.uid;
      
      // Only owner can delete room
      allow delete: if request.auth != null 
        && resource.data.ownerId == request.auth.uid;
      
      // Room members subcollection
      match /members/{memberId} {
        allow read: if request.auth != null;
        allow write: if request.auth != null 
          && (get(/databases/$(database)/documents/rooms/$(roomId)).data.ownerId == request.auth.uid
              || memberId == request.auth.uid);
      }
      
      // Room data (configurations)
      match /data/{docId} {
        // Members can read
        allow read: if request.auth != null 
          && exists(/databases/$(database)/documents/rooms/$(roomId)/members/$(request.auth.uid));
        
        // Editors and owner can write
        allow write: if request.auth != null 
          && exists(/databases/$(database)/documents/rooms/$(roomId)/members/$(request.auth.uid))
          && (get(/databases/$(database)/documents/rooms/$(roomId)/members/$(request.auth.uid)).data.role in ['owner', 'editor']);
      }
    }
  }
}
```

3. Click **"Publish"**

## Step 5: Register Your App

1. In Firebase Console, click the **gear icon** → **Project settings**
2. Scroll down to **"Your apps"**
3. Click the **Web icon** (`</>`)
4. Enter an app nickname (e.g., "Phasmophobia Tracker Web")
5. **Don't** check "Firebase Hosting"
6. Click **"Register app"**
7. You'll see a config object like this:

```javascript
const firebaseConfig = {
  apiKey: "AIza...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc123"
};
```

8. **Copy these values** - you'll need them in the next step

## Step 6: Configure the App

1. Create a file called `firebase-config.json` in the `Configuration` folder
2. Add your Firebase config:

```json
{
  "apiKey": "YOUR_API_KEY",
  "authDomain": "YOUR_PROJECT.firebaseapp.com",
  "projectId": "YOUR_PROJECT_ID",
  "storageBucket": "YOUR_PROJECT.appspot.com",
  "messagingSenderId": "YOUR_SENDER_ID",
  "appId": "YOUR_APP_ID"
}
```

3. Replace the values with your actual Firebase config from Step 5

## Step 7: Test the App

1. Run `npm start` to launch the app
2. Click the **"Sign In"** button
3. Sign in with your Google account
4. Create a room or join an existing one with a room code

## Troubleshooting

### "Permission denied" errors
- Make sure you've published the Firestore security rules
- Check that you're signed in with Google

### Google Sign-in not working
- Make sure Google is enabled in Authentication → Sign-in method
- Check that your app's domain is authorized (for packaged apps, this is handled automatically)

### Can't connect to Firebase
- Verify your `firebase-config.json` has the correct values
- Make sure your internet connection is working
