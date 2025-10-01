let allCounties = [];
let remainingCounties = [];
let nextCounty = null;

// Load all counties and get next county
async function loadCounties() {
    try {
        // Load all counties from CSV
        const res = await fetch(chrome.runtime.getURL('all_counties.csv'));
        const text = await res.text();
        allCounties = text
            .split("\n")
            .map(line => line.trim().replace(/^"|"$/g, ""))
            .filter(Boolean);
        
        // Get active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        
        // Request remaining counties from content script
        chrome.tabs.sendMessage(tab.id, { action: 'getRemainingCounties' }, (response) => {
            if (chrome.runtime.lastError) {
                console.error('Error:', chrome.runtime.lastError);
                showError('Please refresh the page and try again.');
                return;
            }
            
            if (response && response.remainingCounties) {
                remainingCounties = response.remainingCounties;
                nextCounty = remainingCounties[0] || null;
                
                displayCounties();
                updateStats();
            }
        });
        
    } catch (err) {
        console.error('Error loading counties:', err);
        showError('Error loading counties. Please try again.');
    }
}

// Display counties in UI
// Display counties in UI
function displayCounties() {
    const select = document.getElementById('countySelect');
    const nextCountyBox = document.getElementById('nextCountyBox');
    const nextCountyName = document.getElementById('nextCountyName');
    
    // Show next county
    if (nextCounty) {
        nextCountyName.textContent = nextCounty;
        nextCountyBox.style.display = 'block';
    } else {
        nextCountyName.textContent = 'All counties processed! ✅';
        nextCountyBox.style.background = '#e8f5e9';
        nextCountyBox.style.borderLeftColor = '#4CAF50';
    }
    
    // ✅ CHANGED: Show ALL counties, not just remaining
    select.innerHTML = '<option value="">-- Select a County --</option>';
    
    allCounties.forEach(county => {
        const option = document.createElement('option');
        option.value = county;
        
        // Check if county is already processed
        const isProcessed = !remainingCounties.includes(county);
        
        if (county === nextCounty) {
            // Next county - highlight in green
            option.textContent = `⭐ ${county} (Next)`;
            option.style.fontWeight = 'bold';
            option.style.color = '#4CAF50';
        } else if (isProcessed) {
            // Already processed - show with checkmark
            option.textContent = `✅ ${county} (Completed)`;
            option.style.color = '#999';
        } else {
            // Pending county
            option.textContent = county;
        }
        
        select.appendChild(option);
    });
    
    document.getElementById('loading').style.display = 'none';
    document.getElementById('form').style.display = 'block';
}

// Update statistics
function updateStats() {
    const total = allCounties.length;
    const remaining = remainingCounties.length;
    const processed = total - remaining;
    
    document.getElementById('totalCount').textContent = total;
    document.getElementById('processedCount').textContent = processed;
    document.getElementById('remainingCount').textContent = remaining;
}

// Show error message
function showError(message) {
    document.getElementById('loading').innerHTML = `
        <div class="error">❌ ${message}</div>
    `;
}

// Handle checkbox change
document.getElementById('useSpecificCounty').addEventListener('change', (e) => {
    const select = document.getElementById('countySelect');
    const btnText = document.getElementById('btnText');
    
    if (e.target.checked) {
        select.style.borderColor = '#667eea';
        select.style.background = '#f0f7ff';
        btnText.textContent = '🎯 Run Selected County';
    } else {
        select.style.borderColor = '#e0e0e0';
        select.style.background = 'white';
        btnText.textContent = nextCounty ? `🚀 Start Next County (${nextCounty})` : '✅ All Done';
    }
});

// Handle dropdown selection
document.getElementById('countySelect').addEventListener('change', (e) => {
    const checkbox = document.getElementById('useSpecificCounty');
    const btnText = document.getElementById('btnText');
    
    if (e.target.value && checkbox.checked) {
        btnText.textContent = `🎯 Run: ${e.target.value}`;
    }
});

// Handle Continue button click
document.getElementById('continueBtn').addEventListener('click', async () => {
    const selectedCounty = document.getElementById('countySelect').value;
    const useSpecific = document.getElementById('useSpecificCounty').checked;
    const continueBtn = document.getElementById('continueBtn');
    
    // Validation
    if (useSpecific && !selectedCounty) {
        alert('⚠️ Please select a county when using manual mode.');
        return;
    }
    
    if (!useSpecific && !nextCounty) {
        alert('✅ All counties have been processed!');
        return;
    }
    
    // Disable button during processing
    continueBtn.disabled = true;
    continueBtn.textContent = 'Starting...';
    
    try {
        // Get active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        
        // Send message to content script
        chrome.tabs.sendMessage(tab.id, {
            action: 'startProcess',
            useSpecificCounty: useSpecific,
            selectedCounty: selectedCounty || null
        }, (response) => {
            if (chrome.runtime.lastError) {
                console.error('Error sending message:', chrome.runtime.lastError);
                alert('❌ Error starting process. Please refresh the page and try again.');
                continueBtn.disabled = false;
                continueBtn.innerHTML = '<span id="btnText">🚀 Start Next County</span>';
            } else {
                console.log('✅ Process started successfully');
                // Close popup after starting
                window.close();
            }
        });
    } catch (error) {
        console.error('Error:', error);
        alert('❌ An error occurred. Please try again.');
        continueBtn.disabled = false;
        continueBtn.innerHTML = '<span id="btnText">🚀 Start Next County</span>';
    }
});

// Load counties on popup open
loadCounties();