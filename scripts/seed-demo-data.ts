/**
 * seed-demo-data.ts
 *
 * Bootstrap Firestore for a fresh deployment of Atos-Go-Next.
 *
 * What it does:
 *  1. Reads install.config.json from the repository root.
 *  2. Clears all transient/user-generated collections (users, runs, leads,
 *     photos, bingo boards, briefing feed, audit logs, moderation logs,
 *     team pins, audio briefs).
 *  3. Preserves demo content (demos, Next26_Knowledge).
 *  4. Seeds Authorized_Users/{bootstrap_admin_email} with role "admin".
 *  5. Seeds System_Config/bootstrap with adminEmail, allowedDomain, seededAt.
 *
 * Usage (from the repository root):
 *   FIREBASE_PROJECT_ID=<id> FIREBASE_DATABASE_ID=<id> \
 *     npx tsx scripts/seed-demo-data.ts
 *
 * In production, Application Default Credentials are used automatically
 * (no FIREBASE_PRIVATE_KEY / FIREBASE_CLIENT_EMAIL required).
 * For local runs, set FIREBASE_PRIVATE_KEY and FIREBASE_CLIENT_EMAIL.
 */

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, WriteBatch } from 'firebase-admin/firestore';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Load install config
// ---------------------------------------------------------------------------

const configPath = path.join(ROOT, 'install.config.json');
if (!fs.existsSync(configPath)) {
  console.error(
    '❌ install.config.json not found.\n' +
    '   Copy install.config.json.example to install.config.json and fill in your values.',
  );
  process.exit(1);
}

interface InstallConfig {
  bootstrap_admin_email: string;
  gcp_project_id: string;
  firebase_database_id: string;
  allowed_domain?: string;
  gcp_region?: string;
  cloud_run_service_name?: string;
  github_repo?: string;
}

const installConfig: InstallConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminEmail = (installConfig.bootstrap_admin_email ?? '').toLowerCase().trim();
if (!adminEmail) {
  console.error('❌ install.config.json must include a non-empty bootstrap_admin_email.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Firebase Admin initialisation
// ---------------------------------------------------------------------------

const projectId = process.env.FIREBASE_PROJECT_ID || installConfig.gcp_project_id;
const dbId = process.env.FIREBASE_DATABASE_ID || installConfig.firebase_database_id;

if (!projectId || !dbId) {
  console.error(
    '❌ Could not determine Firebase project ID or database ID.\n' +
    '   Set FIREBASE_PROJECT_ID and FIREBASE_DATABASE_ID environment variables,\n' +
    '   or ensure gcp_project_id and firebase_database_id are set in install.config.json.',
  );
  process.exit(1);
}

if (!getApps().length) {
  if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
    let privateKey = process.env.FIREBASE_PRIVATE_KEY;
    if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
      privateKey = privateKey.slice(1, -1);
    }
    privateKey = privateKey.replace(/\\n/g, '\n');
    initializeApp({
      credential: cert({
        projectId,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey,
      }),
    });
  } else {
    // Application Default Credentials (Cloud Run, gcloud auth application-default login, etc.)
    initializeApp({ projectId });
  }
}

const db = getFirestore(undefined, dbId);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Delete every document in a Firestore collection in batches of 400.
 * Admin SDK bypasses security rules — no auth required.
 */
async function clearCollection(collectionName: string): Promise<number> {
  let deleted = 0;
  let snapshot = await db.collection(collectionName).limit(400).get();

  while (!snapshot.empty) {
    const batch: WriteBatch = db.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snapshot.size;
    snapshot = await db.collection(collectionName).limit(400).get();
  }

  return deleted;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function seed() {
  console.log(`🌱  Seeding project: ${projectId} / database: ${dbId}`);
  console.log(`👤  Bootstrap admin: ${adminEmail}`);
  console.log('');

  // --- Step 1: Clear transient collections --------------------------------
  const transientCollections = [
    'users',
    'runs',
    'Next26_Leads',
    'Next26_Photos',
    'Next26_BingoBoards',
    'Live_Briefing_Feed',
    'Audit_Logs',
    'Moderation_Logs',
    'team_pins',
    'audio_briefs',
  ];

  console.log('🗑️   Clearing transient collections...');
  for (const col of transientCollections) {
    const count = await clearCollection(col);
    if (count > 0) {
      console.log(`   ✓ Cleared ${count} document(s) from ${col}`);
    } else {
      console.log(`   – ${col} was already empty`);
    }
  }
  console.log('');

  // --- Step 2: Seed Authorized_Users --------------------------------------
  console.log('🔐  Seeding Authorized_Users...');
  await db.collection('Authorized_Users').doc(adminEmail).set({
    email: adminEmail,
    role: 'admin',
    addedAt: Date.now(),
  });
  console.log(`   ✓ Authorized_Users/${adminEmail} → role: admin`);
  console.log('');

  // --- Step 3: Seed System_Config/bootstrap --------------------------------
  console.log('⚙️   Seeding System_Config/bootstrap...');
  const bootstrapDoc: Record<string, unknown> = {
    adminEmail,
    seededAt: Date.now(),
  };
  if (installConfig.allowed_domain) {
    bootstrapDoc.allowedDomain = installConfig.allowed_domain;
  }
  await db.collection('System_Config').doc('bootstrap').set(bootstrapDoc);
  console.log(`   ✓ System_Config/bootstrap → adminEmail: ${adminEmail}`);
  if (installConfig.allowed_domain) {
    console.log(`   ✓ System_Config/bootstrap → allowedDomain: ${installConfig.allowed_domain}`);
  }
  console.log('');

  console.log('✅  Seed complete.');
  console.log('');
  console.log('Next steps:');
  console.log('  1. Deploy Firestore rules:  firebase deploy --only firestore:rules,storage');
  console.log(`  2. Sign in as ${adminEmail} to receive the admin role.`);
  console.log('  3. Use the Admin Dashboard to invite additional users.');
}

seed().then(() => process.exit(0)).catch((err) => {
  console.error('❌  Seed failed:', err);
  process.exit(1);
});
