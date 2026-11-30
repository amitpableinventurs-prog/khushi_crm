// Languages of the driver app. `speech` is the speech-recognition / text-to-speech language;
// Bhojpuri, Rajasthani and Haryanvi have no speech engines of their own, so they use Hindi speech.
// Keep in sync with frontend/src/i18n/languages.js.
const LANGUAGES = [
    { code: 'hi', name: 'Hindi', native: 'हिन्दी', speech: 'hi-IN' },
    { code: 'en', name: 'English', native: 'English', speech: 'en-IN' },
    { code: 'bn', name: 'Bengali', native: 'বাংলা', speech: 'bn-IN' },
    { code: 'mr', name: 'Marathi', native: 'मराठी', speech: 'mr-IN' },
    { code: 'te', name: 'Telugu', native: 'తెలుగు', speech: 'te-IN' },
    { code: 'ta', name: 'Tamil', native: 'தமிழ்', speech: 'ta-IN' },
    { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', speech: 'gu-IN' },
    { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', speech: 'kn-IN' },
    { code: 'ml', name: 'Malayalam', native: 'മലയാളം', speech: 'ml-IN' },
    { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ', speech: 'or-IN' },
    { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', speech: 'pa-IN' },
    { code: 'as', name: 'Assamese', native: 'অসমীয়া', speech: 'as-IN' },
    { code: 'ur', name: 'Urdu', native: 'اردو', speech: 'ur-IN', rtl: true },
    { code: 'bho', name: 'Bhojpuri', native: 'भोजपुरी', speech: 'hi-IN' },
    { code: 'raj', name: 'Rajasthani / Marwari', native: 'राजस्थानी', speech: 'hi-IN' },
    { code: 'bgc', name: 'Haryanvi', native: 'हरियाणवी', speech: 'hi-IN' },
];

module.exports = { LANGUAGES, CODES: LANGUAGES.map(l => l.code) };
