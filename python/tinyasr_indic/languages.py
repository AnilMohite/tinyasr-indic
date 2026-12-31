"""The supported languages, and the model file each one needs."""

_HINDI = "hi-mr-ur.tzf.gz"
_EASTERN = "gu-bn-pa-si-or-as.tzf.gz"
_SOUTHERN = "ta-te-kn-ml.tzf.gz"

LANGUAGES = {
    "hi": _HINDI, "mr": _HINDI, "ur": _HINDI,
    "bn": _EASTERN, "gu": _EASTERN, "pa": _EASTERN, "or": _EASTERN, "as": _EASTERN,
    "ta": _SOUTHERN, "te": _SOUTHERN, "kn": _SOUTHERN, "ml": _SOUTHERN,
    "en": "en-es-it-pt.tzf.gz",
}  # fmt: skip
