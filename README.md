# NearNest

NearNest has a Vite/React website in `src/` and an Expo Router mobile app in `app/`. Shared mobile data and Supabase code is in `src-mobile/`.

## Requirements

- Node.js 22.13 or newer (Expo SDK 58 requirement)
- npm

## Setup

Install dependencies:

```sh
npm ci
```

For a new checkout, copy `.env.example` to `.env` and set the **URL and publishable key from the same active Supabase project** in both the `VITE_` and `EXPO_PUBLIC_` variables. Keep `.env` private and never add a Supabase service-role/secret key to client variables. Restart the relevant server after changing `.env`.

## Run the website

```sh
npm run dev
```

Open `http://localhost:5173`.

## Run the Expo app

```sh
npx expo start --clear
```

Open it with Expo Go for SDK 58, or use an Android/iOS development build. Expo Go is for development; a Play Store release needs a signed Android App Bundle and Play Console setup.

## Checks

```sh
npm run lint
npm test
npm run build
npx expo-doctor
npx expo export --platform android
```

Supabase email confirmation, redirect URLs, database migrations/RLS, Storage policies, and location-provider limits must be configured and verified for the owner’s project before public launch. Public Nominatim and Overpass endpoints can rate-limit requests and are not a production-scale service guarantee.
