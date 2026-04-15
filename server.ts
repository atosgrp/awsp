import { getAuth } from 'firebase/auth';

/**
 * Communicates with our Cloud Run backend (/api/gemini)
 * rather than talking to Google directly.
 */
export const fetchLiveGoogleUpdates = async (prompt: string) => {
  const auth = getAuth();
  const user = auth.currentUser;

  // 1. Check for the user (The Atos security guard)
  if (!user) {
    throw new Error('You must be signed in to use Atos Intel.');
  }

  // 2. Get the Firebase ID Token (The "Security Badge")
  // This is what our server's 'authenticate' middleware checks.
  const idToken = await user.getIdToken();

  // 3. Make the call to YOUR server
  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${idToken}`,
    },
    body: JSON.stringify({ prompt }),
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || 'AI service request failed');
  }

  const data = await response.json();

  // 4. Return the text (Genkit sends back { text: "..." })
  return data.text;
};