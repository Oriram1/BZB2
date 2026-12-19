# Chat media screening

With no configuration, task-screen flags attachments for manual review. Text-only messages use the existing text service. Deploy the database changes and matching handler together. Older handlers cannot release newly queued attachments.

Use only a private HTTPS endpoint approved for data from minors. Before enabling it, verify retention, logging, cost and access controls, update the privacy notice with the operator and processing terms, and test with synthetic Hebrew samples. Configure these server-side secrets together.

- `CHAT_MEDIA_API_BASE` - OpenAI-compatible base URL including the API version, without a trailing slash
- `CHAT_MEDIA_API_KEY` - bearer credential
- `CHAT_MEDIA_MODEL` - vision and text model with JSON output at `/chat/completions`
- `CHAT_SPEECH_MODEL` - Hebrew transcription model at `/audio/transcriptions`

The service receives the file and caption in separate steps for speech, together for images. No account identifiers are added. Disable body logging at the gateway. The application does not persist transcripts. Unsupported formats, files above 8 MiB, errors and uncertain results require manual review. Monitor the flagged queue and unchecked retries. Unsetting the base URL switches new attachments to staff review.
