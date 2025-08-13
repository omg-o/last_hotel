// PDF Upload and Training
async function handleFileUpload(file) {
    const formData = new FormData();
    formData.append('file', file);

    try {
        showLoadingIndicator('Uploading and training AI...');
        
        const response = await fetch('/api/admin/upload-document', {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            throw new Error('Upload failed');
        }

        const result = await response.json();
        hideLoadingIndicator();
        showToast('Document uploaded and AI trained successfully!', 'success');
        scanDocuments(); // Refresh document list
    } catch (error) {
        hideLoadingIndicator();
        showToast('Failed to upload and train: ' + error.message, 'error');
    }
}

// UI Helpers
function showLoadingIndicator(message = 'Processing...') {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.querySelector('p').textContent = message;
        overlay.style.display = 'flex';
    }
}

function hideLoadingIndicator() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.style.display = 'none';
    }
}