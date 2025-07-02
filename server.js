const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
require("dotenv").config();

const app = express();

// Configuration de Multer pour conserver l'extension .wav
const storage = multer.diskStorage({
  destination: "uploads/",
  filename: function (req, file, cb) {
    // Générer un nom de fichier aléatoire avec extension .wav
    const randomName = 'A' + 
      Math.floor(Math.random() * 9 + 1) + 
      Math.floor(Math.random() * 9 + 1) + 
      Math.floor(Math.random() * 9 + 1);
    cb(null, randomName + '.wav');
  }
});

const upload = multer({ storage: storage });

// Middleware pour autoriser les requêtes CORS
app.use(cors({ origin: "https://plateforme-du-drone.vercel.app/" }));

// Middleware pour parser le corps de la requête en JSON
app.use(express.json());

// MongoDB connection
mongoose
  .connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => {
    console.log("Connecté à MongoDB !");
  })
  .catch((err) => {
    console.error("Erreur de connexion à MongoDB :", err);
  });

// Schéma et modèle Location inchangés
const LocationSchema = new mongoose.Schema({
  coordinates: Array,
  audioLink: String,
  title: String,
createdAt: {
    type: Date,
    default: Date.now, // Pour la date générale de l’enregistrement
  },
});

const Location = mongoose.model("Location", LocationSchema);

const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegPath);
const fs = require('fs');

app.post("/upload", upload.single("audio"), async (req, res) => {
  try {
    const coordinates = JSON.parse(req.body.coordinates);
    const title = req.body.title;
    
    // Chemin du fichier original
    const originalPath = req.file.path;
    // Chemin du fichier converti
    const convertedFilename = req.file.filename.replace('.wav', '1.wav');
    const convertedPath = path.join('uploads', convertedFilename);

    // Conversion forcée vers WAV PCM 16-bit 44.1kHz stéréo
    await new Promise((resolve, reject) => {
      ffmpeg(originalPath)
        .audioCodec('pcm_s16le')
        .audioFrequency(44100)
        .audioChannels(2)
        .format('wav')
        .on('end', () => {
          // Supprimer le fichier original
          fs.unlinkSync(originalPath);
          resolve();
        })
        .on('error', reject)
        .save(convertedPath);
    });

    // Utiliser le fichier converti pour le lien
    const audioLink = `${req.protocol}://${req.get("host")}/uploads/${convertedFilename}`;
    
    const location = new Location({ coordinates, audioLink, title });
    await location.save();

    res.json({
      message: "Données sauvegardées avec succès.",
      audioLink,
      confirmation: "Les coordonnées, le titre et le lien audio ont été enregistrés dans la base de données.",
    });
  } catch (error) {
    console.error("Erreur dans /upload :", error);
    res.status(500).send(error.message);
  }
});


app.get("/projects", async (req, res) => {
  try {
    const projects = await Location.find(); // Récupérer tous les projets
    console.log("Projets récupérés :", projects); // Log des projets récupérés
    res.json(projects);
  } catch (error) {
    console.error("Erreur lors de la récupération des projets :", error);
    res.status(500).send("Erreur lors de la récupération des projets.");
  }
});

app.delete("/projects/:id", async (req, res) => {
  try {
    const { id } = req.params;
    console.log("ID du projet à supprimer :", id); // Log de l'ID du projet
    await Location.findByIdAndDelete(id); // Supprimer le projet
    console.log("Projet supprimé avec succès :", id); // Log de confirmation
    res.status(200).send("Projet supprimé avec succès !");
  } catch (error) {
    console.error("Erreur lors de la suppression du projet :", error);
    res.status(500).send("Erreur lors de la suppression du projet.");
  }
});

// Endpoint qui envoi le lien audio pour la diffusion 
// Déclarez cette variable globale en haut de votre fichier (avec currentMessage)
let currentAudioLink = null;

// Modifiez votre endpoint /audio pour mettre à jour currentAudioLink
app.post("/audio", (req, res) => {
  const { audioLink } = req.body;

  if (!audioLink) {
    console.error("Lien audio manquant dans la requête !");
    return res.status(400).send("Lien audio manquant !");
  }

  currentAudioLink = audioLink; // Stocke le lien complet
  
  console.log("Lien audio reçu pour diffusion :", audioLink);
  res.json({
    message: "Stockée avec succès !",
    audioLink: audioLink,
  });
});

app.get('/link', (req, res) => {
  if (!currentAudioLink) {
    return res.status(404).send('No audio link available');
  }
  // Envoie uniquement le chemin relatif
  res.send('/uploads/' + path.basename(currentAudioLink)); 
});


// Variable globale pour stocker le dernier message à diffuser
let currentMessage = null;


// Nouvel endpoint pour gérer le message à diffuser
app.post('/set-message', (req, res) => {
  const { audioLink } = req.body;
  
  if (!audioLink) {
    return res.status(400).json({ error: 'audioLink is required' });
  }

  // Extraire juste le nom du fichier sans extension
  const fileName = path.basename(audioLink, '.wav');
  currentMessage = fileName;

  console.log(`Message à diffuser défini : ${fileName}`);
  res.json({ success: true, message: fileName });
});

// Endpoint pour récupérer le message actuel
app.get('/message', (req, res) => {
  if (!currentMessage) {
    return res.status(404).json({ error: 'No message to broadcast' });
  }
  res.json({currentMessage});
});


// Endpoint pour confirmer la réception du message par l'ESP32
app.post('/confirm', (req, res) => {
  try {
    console.log("Confirmation de réception reçue de l'ESP32");
    
    // Réinitialiser les variables globales
    currentMessage = null;
    
    res.json({ 
      success: true, 
      message: "Message confirmé et supprimé du serveur" 
    });
  } catch (error) {
    console.error("Erreur dans /confirm :", error);
    res.status(500).json({ error: error.message });
  }
});

app.use("/uploads", express.static("uploads"));

app.listen(3000, () => {
  console.log("Serveur démarré sur http://localhost:3000");
});
