// The supported languages, and the model file each one needs.
const HINDI = "hi-mr-ur.tzf.gz";
const EASTERN = "gu-bn-pa-si-or-as.tzf.gz";
const SOUTHERN = "ta-te-kn-ml.tzf.gz";

export const MODEL_FILES = {
  hi: HINDI, mr: HINDI, ur: HINDI,
  bn: EASTERN, gu: EASTERN, pa: EASTERN, or: EASTERN, as: EASTERN,
  ta: SOUTHERN, te: SOUTHERN, kn: SOUTHERN, ml: SOUTHERN,
  en: "en-es-it-pt.tzf.gz",
};

export const LANGUAGES = {
  hi: "Hindi", mr: "Marathi", ur: "Urdu", bn: "Bengali", gu: "Gujarati", pa: "Punjabi", or: "Odia",
  as: "Assamese", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam", en: "English",
};
