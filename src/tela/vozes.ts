import { useEffect, useState } from 'react';

/** As vozes em português que o sistema oferece. A lista pode chegar depois. */
export function useVozes(): SpeechSynthesisVoice[] {
  const [v, setV] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const ler = () => setV(speechSynthesis.getVoices().filter((x) => /^pt/i.test(x.lang)));
    ler();
    speechSynthesis.addEventListener('voiceschanged', ler);
    return () => speechSynthesis.removeEventListener('voiceschanged', ler);
  }, []);
  return v;
}
