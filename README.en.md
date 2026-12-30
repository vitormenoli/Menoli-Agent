# Menoli

A personal voice assistant with a sound-reactive 3D core. It runs on your PC and thinks with the AI you choose: cloud, router, Claude Code, OpenCode, or local models through Ollama. The interface and the built-in commands are in Brazilian Portuguese.

[Try the demo](https://vitormenoli.github.io/Menoli-Agent/) · [Português](README.md) · [Security](SECURITY.md)

![Menoli main screen](docs/imagens/principal.png)

The demo uses a simulated brain and a simulated PC.

## Install

You need Git and Node.js 20.19 or newer.

```powershell
git clone https://github.com/vitormenoli/Menoli-Agent.git
cd Menoli-Agent
npm install
npm start
```

Your browser opens and a short setup asks for a name, color, AI and voice. macOS and Linux are **untested**; real use has only been checked on Windows 11.

**So far only Claude Code and Ollama have been tested with real answers.** LM Studio, routers, OpenCode as the brain, keyed APIs and speech with a real microphone are still **untested**.

## Features

- Tasks, reminders, local calendar, notes and memory, even with no AI connected.
- PC status, opening programs and sites, and file search inside folders you allow.
- Sends work to Claude Code or OpenCode, read-only by default.
- Providers: Ollama, LM Studio, Claude, OpenAI, Gemini, Groq, DeepSeek, Mistral, xAI, OpenRouter, 9Router, FreeLLMAPI, LiteLLM and any OpenAI-compatible API, with an optional fallback.
- Window control on Windows: bring to front, minimize, snap to a side, move to another monitor, switch browser tabs. Closing always asks first.
- Per-tool permissions (free, ask first, blocked), an activity log, and undo where possible.
- Change voice, volume, name, color, microphone or AI by asking, with undo. Loosening permissions always takes a click.
- When you ask for a video or course about AI coding, it may suggest one by the project's creator, at most once a day and always with other sources. Turn it off in Settings, Memory tab.
- Wake by name and interrupt by speaking, through the browser or a local speech server.
- Small plugins, with two examples.

## Privacy

The server only listens on `127.0.0.1` and only accepts the window it opened. API keys never reach the browser. Cloud AIs receive your conversation and saved memory. **Browser speech recognition may send microphone audio to the browser vendor**; use on-device recognition, a local speech server, or text only to avoid that.

## License

[MIT](LICENSE). Made by [Vitor Menoli](https://www.youtube.com/@vitor.menoli). See [third-party licenses](THIRD_PARTY.md). Independent project, not affiliated with the AI companies mentioned.
