/** Codes and English names of the supported languages. */
export declare const LANGUAGES: Readonly<Record<Language, string>>;

export type Language = "hi" | "mr" | "ur" | "bn" | "gu" | "pa" | "or" | "as" | "ta" | "te" | "kn" | "ml" | "en";

export interface Word {
  text: string;
  /** Seconds from the start of the audio. */
  start: number;
  end: number;
  /** Written without a space before it. */
  join?: true;
}

export interface Transcript {
  text: string;
  words: Word[];
  /** Null if there was no speech to detect a language from. */
  language: Language | null;
  /** False for live text that may still change. The next transcript replaces it. */
  isFinal: boolean;
}

export interface Options {
  /** A language, or "auto" (the default) to detect it. Giving the language is more reliable. */
  language?: Language | "auto";
  /** With "auto", the languages to choose from. The fewer, the more reliable the choice. */
  languages?: Language[];
  /** A folder on your own server with the model files. By default they come from Hugging Face. */
  modelsUrl?: string | URL;
  /** Called while a model downloads, with sizes in bytes. Models are kept in the browser's cache. */
  onProgress?: (progress: { file: string; loaded: number; total?: number }) => void;
}

export interface Stream {
  /** Adds mono audio. */
  push(samples: Float32Array): Promise<void>;
  /** Makes all text final now. */
  flush(): Promise<void>;
  close(): Promise<void>;
}

export interface STT {
  /** Transcribes a complete recording. sampleRate is only for a Float32Array, and is 16000 by default. */
  transcribe(
    audio: Blob | ArrayBuffer | AudioBuffer | Float32Array,
    options?: { sampleRate?: number },
  ): Promise<Transcript>;
  /** Transcribes the microphone. Call it from a click. stop() resolves when the last text has arrived. */
  listen(options: {
    onText: (transcript: Transcript) => void;
    onError?: (error: Error) => void;
  }): Promise<{ stop(): Promise<void> }>;
  /** Transcribes live audio from another source, such as a call. */
  stream(options: {
    onText: (transcript: Transcript) => void;
    /** 16000 by default. */
    sampleRate?: number;
    /** Make text final whenever the speaker pauses. True by default. */
    flushOnPause?: boolean;
  }): Stream;
  /** Stops everything and frees the memory. */
  close(): void;
}

/** Loads the engine and the models. Create it once and reuse it. */
export declare function createSTT(options?: Options): Promise<STT>;
