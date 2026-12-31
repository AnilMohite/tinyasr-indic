import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import SpeechToText from "./SpeechToText.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <SpeechToText language="hi" />
  </StrictMode>,
);
