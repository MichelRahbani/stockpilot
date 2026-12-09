# Bullpen app (iPhone + Android)

The app is a thin native shell that opens https://mystockspilot.com/app/. Anything you push to the site
shows up in the app right away, no store review needed for site changes.

## One-time setup on your Mac
1. Install Xcode (App Store, free) and Node (https://nodejs.org). For Android also install Android Studio.
2. In Terminal:
   ```
   cd stockpilot/mobile
   npm install
   npx cap add ios
   npx cap add android
   npm run assets      # makes every icon size and the splash screen from resources/
   npx cap sync
   npm run ios         # opens Xcode
   ```
3. In Xcode: click the App target, Signing & Capabilities, choose your Team (your Apple Developer account),
   set the Bundle Identifier to com.mystockspilot.bullpen.
4. Plug in your iPhone, press Play. The app should open on your phone.

## Put it in the App Store
1. Join the Apple Developer Program: https://developer.apple.com/programs ($99 a year).
2. Create the app in App Store Connect (https://appstoreconnect.apple.com): name Bullpen, bundle id above.
3. In Xcode: Product, Archive, then Distribute App, App Store Connect, Upload.
4. In App Store Connect fill in the listing (see store-listing.md), add screenshots (6.7 inch iPhone), pick the build, Submit for Review.

## Google Play
1. Create a Play Console account: https://play.google.com/console ($25 once).
2. `npm run android`, then Build, Generate Signed Bundle (AAB), upload it to a new app in Play Console.
3. Fill in the listing and content rating, submit.
New personal Play accounts must run a closed test with 12 testers for 14 days before going public.

## Things the reviewers check (already done)
- Account deletion inside the app (Account menu, Delete account).
- Filter for hateful language on everything people type.
- Privacy policy at https://mystockspilot.com/privacy
- It says clearly that Bullpen is a game with virtual money, not real investing.
