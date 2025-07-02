const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
require("dotenv").config();
const { createClient } = require('@supabase/supabase-js');
const { Readable, PassThrough } = require("stream");

const app = express();

// Configuration Supabase
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

// Configuration de Multer (stockage en mémoire)
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

// Middleware CORS
app.use(cors({ origin: "https://plateforme-du-drone.vercel.app" }));
app.use(express.json());

// Connexion MongoDB
mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log("Connecté à MongoDB !"))
  .catch(err => console.error("Erreur de connexion à MongoDB :", err));

// Schéma Location
const LocationSchema = new mongoose.Schema({
  coordinates: Array,
  audioLink: String,
  title: String,
  createdAt: { type: Date, default: Date.now },
});
const Location = mongoose.model("Location", LocationSchema);

const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegPath);

// Variables globales
let currentAudioLink = null;
let currentMessage = null;

// Endpoint pour uploader un fichier audio
app.post("/upload", upload.single("audio"), async (req, res) => {
  try {
    const coordinates = JSON.parse(req.body.coordinates);
    const title = req.body.title;
    
    // Générer un nom de fichier aléatoire
    const randomName = 'A' + 
      Math.floor(Math.random() * 9 + 1) + 
      Math.floor(Math.random() * 9 + 1) + 
      Math.floor(Math.random() * 9 + 1) + '.wav';

    // Conversion du fichier

const convertedBuffer = await new Promise((resolve, reject) => {
  const chunks = [];
  const inStream  = Readable.from(req.file.buffer); // flux d'entrée
  const outStream = new PassThrough();              // flux de sortie

  ffmpeg(inStream)
    .inputFormat(req.file.mimetype.split("/")[1] || "mp3") // "mp3", "wav", etc.
    .audioCodec("pcm_s16le")
    .audioFrequency(44100)
    .audioChannels(2)
    .format("wav")
    .on("stderr", line => console.log("[ffmpeg]", line))   // DEBUG pratique
    .on("error", reject)
    .pipe(outStream);

  outStream.on("data", chunk => chunks.push(chunk));
  outStream.on("end", () => resolve(Buffer.concat(chunks)));
});


    // Upload vers Supabase Storage
    const { data, error } = await supabase.storage
      .from('audio-bucket')
      .upload(`public/${randomName}`, convertedBuffer, {
        contentType: 'audio/wav',
        upsert: false
      });

    if (error) throw error;

    // Récupérer l'URL publique
    const { data: { publicUrl } } = supabase.storage
      .from('audio-bucket')
      .getPublicUrl(`public/${randomName}`);

    // Enregistrement dans MongoDB
    const location = new Location({ 
      coordinates, 
      audioLink: publicUrl, 
      title 
    });
    await location.save();

    res.json({
      message: "Données sauvegardées avec succès.",
      audioLink: publicUrl,
      confirmation: "Les coordonnées, le titre et le lien audio ont été enregistrés.",
    });
  } catch (error) {
    console.error("Erreur dans /upload :", error);
    res.status(500).send(error.message);
  }
});

// Récupérer tous les projets
app.get("/projects", async (req, res) => {
  try {
    const projects = await Location.find();
    console.log("Projets récupérés :", projects);
    res.json(projects);
  } catch (error) {
    console.error("Erreur lors de la récupération des projets :", error);
    res.status(500).send("Erreur lors de la récupération des projets.");
  }
});

// Supprimer un projet
app.delete("/projects/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const project = await Location.findById(id);
    
    if (!project) {
      return res.status(404).send("Projet non trouvé");
    }

    // Supprimer le fichier audio de Supabase
    const filePath = project.audioLink.split('/').pop();
    const { error } = await supabase.storage
      .from('audio-bucket')
      .remove([`public/${filePath}`]);

    if (error) console.error("Erreur suppression fichier:", error);

    // Supprimer l'entrée MongoDB
    await Location.findByIdAndDelete(id);
    res.status(200).send("Projet supprimé avec succès !");
  } catch (error) {
    console.error("Erreur lors de la suppression:", error);
    res.status(500).send("Erreur lors de la suppression.");
  }
});

// Gestion de l'audio courant
app.post("/audio", (req, res) => {
  const { audioLink } = req.body;

  if (!audioLink) {
    console.error("Lien audio manquant dans la requête !");
    return res.status(400).send("Lien audio manquant !");
  }

  currentAudioLink = audioLink;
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
  res.send(currentAudioLink);
});

// Gestion des messages
app.post('/set-message', (req, res) => {
  const { audioLink } = req.body;
  
  if (!audioLink) {
    return res.status(400).json({ error: 'audioLink is required' });
  }

  const fileName = path.basename(audioLink, '.wav');
  currentMessage = fileName;

  console.log(`Message à diffuser défini : ${fileName}`);
  res.json({ success: true, message: fileName });
});

app.get('/message', (req, res) => {
  if (!currentMessage) {
    return res.status(404).json({ error: 'No message to broadcast' });
  }
  res.json({ currentMessage });
});

// Confirmation de réception
app.post('/confirm', (req, res) => {
  try {
    console.log("Confirmation de réception reçue de l'ESP32");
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

// Démarrer le serveur
app.listen(3000, () => {
  console.log("Serveur démarré sur http://localhost:3000");
});
