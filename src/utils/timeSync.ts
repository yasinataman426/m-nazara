export let serverTimeOffset = 0;

export const syncServerTime = async () => {
  try {
    const start = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    // Fetch the origin with HEAD to retrieve server's Date header with timeout
    const res = await fetch(window.location.origin, { 
      method: 'HEAD', 
      cache: 'no-store',
      signal: controller.signal 
    });
    clearTimeout(timeoutId);

    const dateHeader = res.headers.get('Date');
    
    if (dateHeader) {
      const serverTime = new Date(dateHeader).getTime();
      const latency = (Date.now() - start) / 2;
      // Calculate offset so we can add it to local Date.now() to get real server time
      serverTimeOffset = serverTime + latency - Date.now();
      console.log(`[TimeSync] Clock synced. Offset: ${serverTimeOffset}ms`);
    }
  } catch (err) {
    // Graceful fallback to local clock
    console.warn("[TimeSync] Failed to sync server time, using local clock:", err);
  }
};

export const getSyncedNow = () => Date.now() + serverTimeOffset;

