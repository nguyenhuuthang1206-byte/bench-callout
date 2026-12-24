let speaking = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** True while the app is talking, so the microphone can ignore it. */
export const isSpeaking = () => speaking;

export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = 1.12;
  const done = () => {
    clearTimeout(timer);
    // The room keeps ringing for a moment after the voice ends.
    timer = setTimeout(() => (speaking = false), 200);
  };
  u.onend = done;
  u.onerror = done;
  speaking = true;
  clearTimeout(timer);
  // Some browsers never fire onend.
  timer = setTimeout(() => (speaking = false), 1500 + text.length * 90);
  speechSynthesis.speak(u);
}

export function hush() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  clearTimeout(timer);
  speaking = false;
}
