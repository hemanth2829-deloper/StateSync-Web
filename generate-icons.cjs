
const sharp = require('sharp');

async function generateIcons() {
  await sharp('public/statesync.svg')
    .resize(192, 192)
    .png()
    .toFile('public/pwa-192x192.png');

  await sharp('public/statesync.svg')
    .resize(512, 512)
    .png()
    .toFile('public/pwa-512x512.png');

  console.log('StateSync PWA icons created successfully!');
}

generateIcons().catch(console.error);
