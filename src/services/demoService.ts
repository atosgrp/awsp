/**
 * demoService — demo catalogue and run-tracking CRUD.
 *
 * Auth / session management lives in authService.
 * User profile / role management lives in userService.
 */

import { Demo, DemoRun } from '../types';
import {
  db,
  doc,
  setDoc,
  collection,
  getDocs,
  deleteDoc,
  addDoc,
  where,
} from '../lib/firebase';
import { orderBy, query } from 'firebase/firestore';
import { OperationType, handleFirestoreError } from '../lib/firestoreError';
import { getCurrentUser } from './userService';

// ---------------------------------------------------------------------------
// Markdown helpers (re-exported for backward compatibility with AdminDashboard)
// ---------------------------------------------------------------------------

export const downloadMarkdown = (markdown: string, filename: string) => {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportDemoToMarkdown = (demo: Demo): string => {
  let md = `# Demo: ${demo.title}\n\n`;
  md += `**Category:** ${demo.category}\n\n`;
  md += `## Description\n${demo.description}\n\n`;
  if (demo.valueProposition) md += `## Value Proposition\n${demo.valueProposition}\n\n`;
  if (demo.importanceAndInnovation) md += `## Importance & Innovation\n${demo.importanceAndInnovation}\n\n`;
  if (demo.demoIntro) md += `## Demo Intro\n${demo.demoIntro}\n\n`;
  if (demo.instructions) md += `## Instructions\n${demo.instructions}\n\n`;
  if (demo.scriptOutline) md += `## Script Outline\n${demo.scriptOutline}\n\n`;
  if (demo.closingRemarks) md += `## Closing Remarks\n${demo.closingRemarks}\n\n`;
  if (demo.demoUrl) md += `## Demo URL\n${demo.demoUrl}\n\n`;
  const demoVideoLinks = demo.links?.demoVideo?.map((link) => link.trim()).filter(Boolean) ?? [];
  const presentationLinks = demo.links?.presentation?.map((link) => link.trim()).filter(Boolean) ?? [];
  const caseStudyLinks = demo.links?.caseStudy?.map((link) => link.trim()).filter(Boolean) ?? [];
  if (demoVideoLinks.length > 0 || presentationLinks.length > 0 || caseStudyLinks.length > 0) {
    md += `## Links\n\n`;
    if (demoVideoLinks.length > 0) {
      md += `### Demo Video\n`;
      demoVideoLinks.forEach((link) => {
        md += `- ${link}\n`;
      });
      md += `\n`;
    }
    if (presentationLinks.length > 0) {
      md += `### Presentation\n`;
      presentationLinks.forEach((link) => {
        md += `- ${link}\n`;
      });
      md += `\n`;
    }
    if (caseStudyLinks.length > 0) {
      md += `### Case Study\n`;
      caseStudyLinks.forEach((link) => {
        md += `- ${link}\n`;
      });
      md += `\n`;
    }
  }
  if (demo.codeSamples?.length) {
    md += `## Code Samples\n\n`;
    demo.codeSamples.forEach((code) => {
      md += `### ${code.label}\n`;
      md += `\`\`\`${code.language.toLowerCase()}\n${code.code}\n\`\`\`\n\n`;
    });
  }
  return md;
};

// ---------------------------------------------------------------------------
// Demo catalogue
// ---------------------------------------------------------------------------

export const demoService = {
  async getDemos(): Promise<Demo[]> {
    try {
      const demosSnap = await getDocs(query(collection(db, 'demos'), orderBy('title')));
      return demosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as Demo));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'demos');
    }
  },

  async saveDemo(demo: Demo): Promise<void> {
    try {
      const { id, ...demoData } = demo;
      await setDoc(doc(db, 'demos', id), demoData);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `demos/${demo.id}`);
    }
  },

  async deleteDemo(id: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'demos', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `demos/${id}`);
    }
  },

  // -------------------------------------------------------------------------
  // Demo run tracking
  // -------------------------------------------------------------------------

  async recordDemoRun(run: Omit<DemoRun, 'id' | 'runAt' | 'userId'>): Promise<void> {
    const user = getCurrentUser();
    if (!user) return;
    try {
      await addDoc(collection(db, 'runs'), { ...run, runAt: Date.now(), userId: user.id });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'runs');
    }
  },

  async getDemoRuns(role?: 'admin' | 'user'): Promise<DemoRun[]> {
    try {
      const user = getCurrentUser();
      if (!user) return [];
      const activeRole = role ?? user.role;
      const q =
        activeRole === 'admin'
          ? query(collection(db, 'runs'), orderBy('runAt', 'desc'))
          : query(
              collection(db, 'runs'),
              where('userId', '==', user.id),
              orderBy('runAt', 'desc'),
            );
      const runsSnap = await getDocs(q);
      return runsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as DemoRun));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'runs');
      return [];
    }
  },

  async resetAllRuns(): Promise<void> {
    try {
      const runsSnap = await getDocs(collection(db, 'runs'));
      const deletePromises = runsSnap.docs.map((d) => deleteDoc(doc(db, 'runs', d.id)));
      await Promise.all(deletePromises);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'runs');
    }
  },
};
