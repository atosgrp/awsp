async function triggerIngest() {
  try {
    const response = await fetch('http://localhost:3000/api/internal/ingest', {
      method: 'POST',
      headers: {
        'x-worker-secret': 'atos-intel-worker-2026'
      }
    });
    const data = await response.json();
    console.log('Ingest triggered:', data);
  } catch (error) {
    console.error('Trigger failed:', error);
  }
}
triggerIngest();
