import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const configPath = path.resolve('./firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function run() {
  const docsSnap = await getDocs(collection(db, 'Next26_Knowledge'));
  for (const doc of docsSnap.docs) {
    const data = doc.data();
    console.log(doc.id, data.title, data.mimeType, !!data.data, !!data.url);
  }
}
run();
