const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
const mqtt = require("mqtt");
const cloudinary = require("cloudinary").v2;
const fs = require("fs");
const axios = require("axios");
require("dotenv").config();


const app = express();

// Configuration Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Configuration MQTT
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://broker.hivemq.com";
const MQTT_TOPIC_GET = "drone/get_message";
const MQTT_TOPIC_CONFIRM = "drone/confirm";
const MQTT_TOPIC_LINK = "drone/link";
const MQTT_TOPIC_FIN = "drone/fin";
const MQTT_TOPIC_BASE_URL = "drone/baseurl";

// Connexion au broker MQTT
const mqttClient = mqtt.connect(MQTT_BROKER);

// Middleware CORS (identique)
app.use(cors({
  origin: ["*", "http://localhost:3001", "https://b82e-41-216-53-81.ngrok-free.app","https://dashboard-drones.vercel.app"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
  allowedHeaders: ["Content-Type", "Authorization", "ngrok-skip-browser-warning", "x-requested-with"],
  credentials: true,
  preflightContinue: false,
  optionsSuccessStatus: 204
}));

app.use(express.json());

// Configuration Multer (temporaire pour la conversion FFmpeg)
const storage = multer.diskStorage({
  destination: "uploads/",
  filename: function (req, file, cb) {
    const randomName = 'A' + Math.floor(Math.random() * 9 + 1);
    cb(null, randomName + '.wav');
  }
});
const upload = multer({ storage: storage });

// Connexion MongoDB (identique)
mongoose.connect(process.env.MONGO_URI, { 
  useNewUrlParser: true, 
  useUnifiedTopology: true 
})
.then(() => console.log("Connecté à MongoDB !"))
.catch(err => console.error("Erreur de connexion à MongoDB :", err));

// Schéma et modèle Location (identique)
const LocationSchema = new mongoose.Schema({
  coordinates: Array,
  audioLink: String,
  title: String,
  createdAt: { type: Date, default: Date.now },
});
const Location = mongoose.model("Location", LocationSchema);

// Configuration FFMPEG (identique)
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegPath);

// Variables globales (identique)
let currentAudioLink = null;
let currentMessage = null;
let messageLock = false;
let baseServerUrl = process.env.BASE_URL || "https://e4ac496eea80.ngrok-free.app";

// Initialisation MQTT (identique)
mqttClient.on("connect", () => {
  console.log("Connecté au broker MQTT");
  mqttClient.subscribe([MQTT_TOPIC_CONFIRM, MQTT_TOPIC_FIN]);
});
mqttClient.on("error", (err) => console.error("Erreur MQTT:", err));
mqttClient.on("message", (topic, message) => {
  const msg = message.toString();
  if (topic === MQTT_TOPIC_CONFIRM) {
    currentMessage = null;
    messageLock = false;
  } else if (topic === MQTT_TOPIC_FIN) {
    currentAudioLink = null;
  }
});

// ==================== ROUTES (MODIFIÉES UNIQUEMENT POUR CLOUDINARY) ====================

// Route /upload (modifiée pour Cloudinary)
app.post("/upload", upload.single("audio"), async (req, res) => {
  try {
    const { coordinates, title } = req.body;
    const originalFilename = req.file.filename; // Ex: "A1.wav"
    const originalPath = req.file.path;

    // 1. Conversion audio avec FFmpeg (identique à ton besoin)
    const convertedFilename = originalFilename.replace('.wav', '1.wav'); // Ex: "A11.wav"
    const convertedPath = path.join('uploads', convertedFilename);

    await new Promise((resolve, reject) => {
      ffmpeg(originalPath)
        .audioCodec('pcm_s16le')
        .audioFrequency(44100)
        .audioChannels(2)
        .format('wav')
        .on('end', () => {
          fs.unlinkSync(originalPath); // Supprime le fichier original après conversion
          resolve();
        })
        .on('error', (err) => {
          fs.unlinkSync(originalPath); // Nettoyage même en cas d'erreur
          reject(err);
        })
        .save(convertedPath);
    });

    // 2. Upload vers Cloudinary
  const publicId = path.parse(convertedFilename).name; // Ex: "A11"

const cloudinaryResponse = await cloudinary.uploader.upload(convertedPath, {
  resource_type: "video",
  folder: "drone-audios",
  public_id: publicId, // <-- Cloudinary va enregistrer avec ce nom
  overwrite: true // pour écraser si le même nom existe déjà
});

    // 3. Suppression du fichier temporaire après upload
    fs.unlinkSync(convertedPath);

    // 4. Sauvegarde dans MongoDB
    const location = new Location({
      coordinates: JSON.parse(coordinates),
      audioLink: cloudinaryResponse.secure_url,
      originalFilename, // Stocke le nom original (ex: "A1.wav")
      title,
    });
    await location.save();

    // Réponse optimisée
    res.json({
      success: true,
      message: "Audio uploadé et converti avec succès !",
      audioLink: cloudinaryResponse.secure_url,
      originalFilename, // Renvoie aussi le nom original au frontend
    });

  } catch (error) {
    console.error("Erreur dans /upload :", error);
    
    // Nettoyage des fichiers temporaires en cas d'erreur
    if (fs.existsSync(originalPath)) fs.unlinkSync(originalPath);
    if (fs.existsSync(convertedPath)) fs.unlinkSync(convertedPath);

    res.status(500).json({
      success: false,
      error: "Échec de l'upload",
      details: error.message,
    });
  }
});

// ==================== ROUTES IDENTIQUES À L'ORIGINAL ====================

// Route /projects (identique)
app.get("/projects", async (req, res) => {
  try {
    const projects = await Location.find().sort({ createdAt: -1 });
    res.json(projects);
  } catch (error) {
    console.error("Erreur lors de la récupération des projets :", error);
    res.status(500).send("Erreur lors de la récupération des projets.");
  }
});

// Route DELETE /projects/:id (identique)
app.delete("/projects/:id", async (req, res) => {
  try {
    const { id } = req.params;
    await Location.findByIdAndDelete(id);
    res.status(200).send("Projet supprimé avec succès !");
  } catch (error) {
    console.error("Erreur lors de la suppression du projet :", error);
    res.status(500).send("Erreur lors de la suppression du projet.");
  }
});

// Route /audio (identique)
app.post("/audio", (req, res) => {
  const { audioLink } = req.body;
  
  if (!audioLink) {
    return res.status(400).json({ error: "Lien audio manquant" });
  }

  // Extraction du nom simple (sans .wav)
  const fileName = path.basename(audioLink).replace('.wav', '');
  currentAudioLink = audioLink;

  mqttClient.publish(MQTT_TOPIC_LINK, fileName, { qos: 1 }, (err) => {
    if (err) {
      console.error("Erreur MQTT:", err);
      return res.status(500).json({ error: "Échec de l'envoi MQTT" });
    }
    
    res.json({ 
      success: true,
      message: `Message "${fileName}" stocké sur le drone`,
      fileName
    });
  });
});

// Route /set-message (identique)
app.post('/set-message', async (req, res) => {
  try {
    const { audioLink } = req.body;
    
    if (!audioLink) {
      return res.status(400).json({ 
        success: false,
        error: 'audioLink is required' 
      });
    }

    const project = await Location.findOne({ audioLink });
    if (!project) {
      return res.status(404).json({ 
        success: false,
        error: 'Projet non trouvé' 
      });
    }

    const fileName = project.originalFilename?.replace('.wav', '') || path.basename(audioLink);
    
    currentMessage = fileName;
    messageLock = true;

    mqttClient.publish(MQTT_TOPIC_GET, JSON.stringify({ 
      currentMessage: fileName 
    }), { qos: 1 }, (err) => {
      if (err) {
        messageLock = false;
        throw new Error("Erreur MQTT");
      }
      
      res.json({ 
        success: true, 
        message: `Message "${fileName}" envoyé au drone`,
        fileName 
      });
    });

  } catch (error) {
    console.error("Erreur dans /set-message:", error);
    res.status(500).json({ 
      success: false,
      error: error.message,
      details: "Échec du lancement de la diffusion" 
    });
  }
});

// Route /set-baseurl (identique)
app.post('/set-baseurl', (req, res) => {
  const { baseUrl } = req.body;
  if (!baseUrl) return res.status(400).json({ error: 'baseUrl is required' });

  baseServerUrl = baseUrl;
  mqttClient.publish(MQTT_TOPIC_BASE_URL, baseUrl, { qos: 1 }, (err) => {
    if (err) {
      console.error("Erreur d'envoi MQTT:", err);
      return res.status(500).json({ error: "Erreur d'envoi de l'URL de base" });
    }
    res.json({ success: true, message: `URL de base mise à jour`, baseUrl });
  });
});



app.get("/uploads/:filename", async (req, res) => {
  try {
    const { filename } = req.params;
    const cloudinaryUrl = `https://res.cloudinary.com/dyfbqfodx/video/upload/drone-audios/${filename}`;
    
    const response = await axios.get(cloudinaryUrl, { responseType: "stream" });
    res.setHeader("Content-Type", "audio/wav");
    response.data.pipe(res);
  } catch (err) {
    res.status(404).json({ error: "Fichier introuvable" });
  }
});


// Routes de compatibilité (identiques)
app.get('/link', (req, res) => {
  res.status(410).json({ error: 'Utilisez MQTT maintenant' });
});

app.post('/fin', (req, res) => {
  res.status(410).json({ error: 'Utilisez MQTT maintenant' });
});

// Démarrer le serveur (identique)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Serveur démarré sur http://localhost:${PORT}`);
  console.log(`URL de base: ${baseServerUrl}`);
  console.log(`Broker MQTT: ${MQTT_BROKER}`);
});
