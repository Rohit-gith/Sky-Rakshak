# Sky Rakshak

Neon arcade shooter. **Touch = full speed + fire. Lift finger = time slows (slow-mo).**

## Abhi khelo (PC browser)
`www/index.html` ko Chrome/Edge mein double-click karke kholo.
Mouse dabaye rakh kar drag karo, ya keyboard ke Arrow keys/WASD use karo. P = pause.

## Web par live (Vercel)
`vercel.json` sirf `www/` folder ko serve karta hai, koi build step nahi hai. Naya version live karne ke liye:
```
npx vercel deploy --prod
```

## Code badalne ke baad Android project update karna
```
npm run sync
```

## Play Store tak ke steps
1. **Android Studio install karo**: https://developer.android.com/studio (isme Java + Android SDK saath aata hai).
2. `npm run android` chalao. Yeh project Android Studio mein khol dega. Pehli baar Gradle sync hone mein kuch minute lagenge.
3. **Phone par test karo**: phone mein Developer options > USB debugging ON karo, USB lagao, phir Android Studio mein ▶ Run dabao.
4. **App icon**: 1024x1024 PNG ko `assets/icon.png` mein rakho, phir yeh chalao: `npx @capacitor/assets generate --android`
5. **Release file (.aab) banao**: Android Studio > Build > Generate Signed App Bundle / APK > Android App Bundle.
   - Ek naya keystore banao (`.jks`). **Is file aur password ko safe rakho.** Iske bina aage update nahi de paoge.
6. **Google Play Console** (https://play.google.com/console) par account banao (one-time $25 fee). Phir:
   - Create app > naam "Sky Rakshak", Game, Free
   - Store listing: short/long description, 512x512 icon, 1024x500 feature graphic, kam se kam 2 phone screenshots
   - Privacy policy URL (game koi data collect nahi karta; ek simple page Vercel par daal sakte ho)
   - Content rating questionnaire (cartoon/fantasy violence), Target audience, Data safety form ("no data collected")
   - Naye personal accounts ke liye: release se pehle **closed testing mein 12 testers, 14 din tak** zaroori hai
   - Production > Create release > `.aab` upload karo > Review ke liye bhejo

## Har update par
`android/app/build.gradle` mein `versionCode` +1 aur `versionName` badhao, phir `npm run sync` chalao aur nayi `.aab` banao.

## Structure
- `www/index.html`, `www/game.js`: poora game (Canvas + JavaScript, sound code se banta hai)
- `android/`: Capacitor ka bana Android project
- `capacitor.config.json`: app id `com.skyrakshak.game`. Play Store par publish hone ke baad yeh id kabhi nahi badal sakti.
