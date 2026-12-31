// Each tinyasr model file covers a group of related languages.
const HINDI_PACK = "hi-mr-ur.tzf.gz";
const EASTERN_PACK = "gu-bn-pa-si-or-as.tzf.gz";
const SOUTHERN_PACK = "ta-te-kn-ml.tzf.gz";

export const LANGUAGES = [
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", model: HINDI_PACK },
  { code: "mr", name: "Marathi", nativeName: "मराठी", model: HINDI_PACK },
  { code: "ur", name: "Urdu", nativeName: "اردو", model: HINDI_PACK },
  { code: "bn", name: "Bengali", nativeName: "বাংলা", model: EASTERN_PACK },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી", model: EASTERN_PACK },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", model: EASTERN_PACK },
  { code: "or", name: "Odia", nativeName: "ଓଡ଼ିଆ", model: EASTERN_PACK },
  { code: "as", name: "Assamese", nativeName: "অসমীয়া", model: EASTERN_PACK },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்", model: SOUTHERN_PACK },
  { code: "te", name: "Telugu", nativeName: "తెలుగు", model: SOUTHERN_PACK },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", model: SOUTHERN_PACK },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം", model: SOUTHERN_PACK },
];

export const findLanguage = (code) => LANGUAGES.find((language) => language.code === code);
