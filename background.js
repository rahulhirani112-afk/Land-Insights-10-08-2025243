// Service Worker for handling S3 operations
// This runs in the background and manages S3 synchronization

console.log("🔧 Background Service Worker Started");

// S3 Configuration - UPDATE THESE VALUES
const S3_CONFIG = {
    bucket: 'your-bucket-name',
    region: 'us-east-1', 
    accessKeyId: 'YOUR_ACCESS_KEY_ID',
    secretAccessKey: 'YOUR_SECRET_ACCESS_KEY',
    fileName: 'processed_counties.json'
};

// Listen for messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'syncToS3') {
        handleS3Sync(request.data)
            .then(result => sendResponse({ success: true, result }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true; // Keep channel open for async response
    }
    
    if (request.action === 'fetchFromS3') {
        handleS3Fetch()
            .then(result => sendResponse({ success: true, data: result }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }
});

// Handle S3 Upload
async function handleS3Sync(processedCounties) {
    try {
        console.log("☁️ Syncing to S3...", processedCounties);
        
        const data = {
            processedCounties: processedCounties,
            lastUpdated: new Date().toISOString(),
            totalProcessed: processedCounties.length
        };

        // Using AWS SDK v3 approach (requires aws-sdk installation)
        // For Chrome Extension, we'll use direct fetch with signed requests
        
        const result = await uploadToS3(data);
        
        console.log("✅ S3 Sync successful");
        
        // Also backup to Chrome storage
        await chrome.storage.local.set({ 
            processedCounties: processedCounties,
            lastS3Sync: new Date().toISOString()
        });
        
        return result;
        
    } catch (error) {
        console.error("❌ S3 Sync failed:", error);
        
        // Fallback: Save to Chrome storage only
        await chrome.storage.local.set({ 
            processedCounties: processedCounties,
            lastS3SyncFailed: new Date().toISOString()
        });
        
        throw error;
    }
}

// Handle S3 Fetch
async function handleS3Fetch() {
    try {
        console.log("☁️ Fetching from S3...");
        
        const data = await fetchFromS3();
        
        console.log("✅ S3 Fetch successful:", data);
        
        // Update local cache
        if (data && data.processedCounties) {
            await chrome.storage.local.set({ 
                processedCounties: data.processedCounties,
                lastS3Fetch: new Date().toISOString()
            });
        }
        
        return data;
        
    } catch (error) {
        console.error("❌ S3 Fetch failed:", error);
        
        // Fallback: Return from Chrome storage
        const local = await chrome.storage.local.get(['processedCounties']);
        return { processedCounties: local.processedCounties || [] };
    }
}

// Upload to S3 using signed request
async function uploadToS3(data) {
    const body = JSON.stringify(data);
    const url = `https://${S3_CONFIG.bucket}.s3.${S3_CONFIG.region}.amazonaws.com/${S3_CONFIG.fileName}`;
    
    const headers = await generateS3Headers('PUT', body);
    
    const response = await fetch(url, {
        method: 'PUT',
        headers: headers,
        body: body
    });
    
    if (!response.ok) {
        throw new Error(`S3 Upload failed: ${response.status} ${response.statusText}`);
    }
    
    return { uploaded: true, timestamp: new Date().toISOString() };
}

// Fetch from S3 using signed request
async function fetchFromS3() {
    const url = `https://${S3_CONFIG.bucket}.s3.${S3_CONFIG.region}.amazonaws.com/${S3_CONFIG.fileName}`;
    
    const headers = await generateS3Headers('GET');
    
    const response = await fetch(url, {
        method: 'GET',
        headers: headers
    });
    
    if (response.status === 404) {
        console.log("📁 File doesn't exist in S3 yet");
        return { processedCounties: [] };
    }
    
    if (!response.ok) {
        throw new Error(`S3 Fetch failed: ${response.status} ${response.statusText}`);
    }
    
    return await response.json();
}

// Generate AWS Signature V4 Headers
async function generateS3Headers(method, body = '') {
    const timestamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const date = timestamp.substr(0, 8);
    
    const headers = {
        'Content-Type': 'application/json',
        'x-amz-date': timestamp,
        'x-amz-content-sha256': await sha256(body)
    };
    
    // Create canonical request
    const canonicalRequest = [
        method,
        `/${S3_CONFIG.fileName}`,
        '', // query string
        `content-type:application/json`,
        `host:${S3_CONFIG.bucket}.s3.${S3_CONFIG.region}.amazonaws.com`,
        `x-amz-content-sha256:${headers['x-amz-content-sha256']}`,
        `x-amz-date:${timestamp}`,
        '',
        'content-type;host;x-amz-content-sha256;x-amz-date',
        headers['x-amz-content-sha256']
    ].join('\n');
    
    // Create string to sign
    const credentialScope = `${date}/${S3_CONFIG.region}/s3/aws4_request`;
    const stringToSign = [
        'AWS4-HMAC-SHA256',
        timestamp,
        credentialScope,
        await sha256(canonicalRequest)
    ].join('\n');
    
    // Calculate signature
    const signature = await calculateSignature(date, stringToSign);
    
    // Create authorization header
    headers['Authorization'] = `AWS4-HMAC-SHA256 Credential=${S3_CONFIG.accessKeyId}/${credentialScope}, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=${signature}`;
    
    return headers;
}

// Calculate AWS Signature V4
async function calculateSignature(date, stringToSign) {
    const kDate = await hmac(`AWS4${S3_CONFIG.secretAccessKey}`, date);
    const kRegion = await hmac(kDate, S3_CONFIG.region);
    const kService = await hmac(kRegion, 's3');
    const kSigning = await hmac(kService, 'aws4_request');
    const signature = await hmac(kSigning, stringToSign);
    
    return arrayBufferToHex(signature);
}

// HMAC-SHA256 function
async function hmac(key, message) {
    const encoder = new TextEncoder();
    const keyData = typeof key === 'string' ? encoder.encode(key) : key;
    const messageData = encoder.encode(message);
    
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    
    return await crypto.subtle.sign('HMAC', cryptoKey, messageData);
}

// SHA-256 hash function
async function sha256(message) {
    const encoder = new TextEncoder();
    const data = encoder.encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return arrayBufferToHex(hashBuffer);
}

// Convert ArrayBuffer to hex string
function arrayBufferToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

// Periodic sync (every 5 minutes)
setInterval(async () => {
    try {
        const local = await chrome.storage.local.get(['processedCounties']);
        if (local.processedCounties && local.processedCounties.length > 0) {
            console.log("🔄 Periodic S3 sync...");
            await handleS3Sync(local.processedCounties);
        }
    } catch (error) {
        console.error("❌ Periodic sync failed:", error);
    }
}, 5 * 60 * 1000); // 5 minutes

console.log("✅ Background Service Worker Ready");