# Drone audio broadcasting — Backend

Backend of a system that broadcasts **audio messages from a drone** over a chosen area. An operator records a message and picks a location on a map; the backend converts the audio, stores it, and sends commands to the drone over **MQTT**.

This is the software side of the research project *Design and Implementation of a LoRa-Based Drone Audio Message Broadcasting System* ([doi:10.5281/zenodo.20259938](https://doi.org/10.5281/zenodo.20259938)).

## How it works

1. **Upload** (`POST /upload`): the operator sends an audio recording with its map coordinates and a title.
2. **Conversion**: FFmpeg converts it to 16-bit PCM WAV, 44.1 kHz, the format the on-board player expects.
3. **Storage**: the file goes to Cloudinary; the location, title and audio link are saved in MongoDB.
4. **Commands to the drone** over MQTT topics:
   - `drone/link` — which audio file to download
   - `drone/get_message` — which message to broadcast now
   - `drone/baseurl` — base URL of the server
5. The drone replies on `drone/confirm` and `drone/fin`, which unlocks the next message.

## API

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/upload` | Upload, convert and store an audio message with its location |
| `GET` | `/projects` | List saved messages and locations |
| `DELETE` | `/projects/:id` | Delete a message |
| `POST` | `/audio` | Send an audio file name to the drone |
| `POST` | `/set-message` | Start broadcasting a message |
| `POST` | `/set-baseurl` | Update the server URL used by the drone |

## Stack

Node.js, Express, MongoDB (Mongoose), MQTT, FFmpeg (`fluent-ffmpeg`), Cloudinary, Multer

## Run locally

```bash
npm install
# .env: MONGO_URI, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
#       MQTT_BROKER (optional), BASE_URL, PORT
node server.js
```

## Author

**Sid DEGUENON**, full stack developer — [GitHub](https://github.com/DgnSid) · [LinkedIn](https://linkedin.com/in/sid-deguenon368561313)
