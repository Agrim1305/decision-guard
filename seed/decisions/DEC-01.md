Title: DEC-1: Real-time transcription vendor
Status: ACTIVE
Owner: Priya N.
Date: 2026-08-28
Component: Voice pipeline
Scope: live meeting transcription
Aliases: STT, speech-to-text, transcription
Chosen: Deepgram streaming API
Rejected options:
- Self-hosted Whisper (GPU cost and 2 to 3 second latency in our tests)
- Google Speech-to-Text (higher cost per minute)
Context: We need sub-second partial transcripts during live meetings. Deepgram met latency and cost targets in a one-week trial.
