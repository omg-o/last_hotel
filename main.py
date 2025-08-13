from fastapi import FastAPI, Request, Form, UploadFile, File, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel
from typing import List, Dict, Any, Optional
import json
import os
import uvicorn
from datetime import datetime
import shutil

# Import your existing hotel bot code
import sys
sys.path.append('.')

# Assuming your hotel_terminal.py is in the same directory
from hotel_terminal import HotelConciergeBot

# FastAPI app initialization
app = FastAPI(title="Hotel Concierge Web App", description="AI-Powered Hotel Concierge Service")

# Mount static files (for CSS, JS, images)
app.mount("/static", StaticFiles(directory="static"), name="static")

# Templates for HTML rendering
templates = Jinja2Templates(directory="templates")

# Simple admin authentication (replace with proper auth in production)
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "hotelpassword123")

def verify_admin_auth(request: Request):
    """Simple admin authentication check"""
    auth = request.headers.get("authorization")
    if not auth:
        return False
    
    try:
        import base64
        scheme, credentials = auth.split()
        if scheme.lower() != "basic":
            return False
        
        decoded = base64.b64decode(credentials).decode()
        username, password = decoded.split(":", 1)
        return username == ADMIN_USERNAME and password == ADMIN_PASSWORD
    except:
        return False

# Pydantic models for API requests
class MessageRequest(BaseModel):
    message: str
    guest_name: Optional[str] = "Valued Guest"

class BookingResponse(BaseModel):
    success: bool
    message: str
    booking_id: Optional[int] = None

class ChatResponse(BaseModel):
    response: str
    timestamp: str
    guest_name: str

# Global bot instance
bot_instance = None

def initialize_bot():
    """Initialize the hotel concierge bot"""
    global bot_instance
    try:
        # Get API key from environment or use default
        GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "AIzaSyA-yZteU_dlM4WtNuJjPQt8iK9mXdHfWMQ")
        GOOGLE_SHEETS_CREDS = os.getenv("GOOGLE_SHEETS_CREDENTIALS")
        
        bot_instance = HotelConciergeBot(
            gemini_api_key=GEMINI_API_KEY,
            google_sheets_credentials=GOOGLE_SHEETS_CREDS
        )
        
        # Load PDF documents if they exist
        pdf_files = []
        if os.path.exists("documents"):
            pdf_files = [f"documents/{f}" for f in os.listdir("documents") if f.endswith('.pdf')]
        
        if pdf_files:
            bot_instance.load_pdf_documents(pdf_files)
            
        print("✅ Hotel Concierge Bot initialized successfully!")
        return True
    except Exception as e:
        print(f"❌ Failed to initialize bot: {e}")
        return False

# Initialize bot on startup
@app.on_event("startup")
async def startup_event():
    if not initialize_bot():
        raise RuntimeError("Failed to initialize bot")
    print("✨ Server started successfully")

# Routes

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    """Serve the main chat interface"""
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/admin", response_class=HTMLResponse)
async def admin_panel(request: Request):
    """Serve the admin panel"""
    if not verify_admin_auth(request):
        return RedirectResponse(url="/admin/login")
    return templates.TemplateResponse("admin.html", {"request": request})

@app.get("/admin/login", response_class=HTMLResponse)
async def admin_login(request: Request):
    """Serve the admin login page"""
    return templates.TemplateResponse("admin_login.html", {"request": request})

@app.post("/admin/authenticate")
async def admin_authenticate(request: Request, username: str = Form(...), password: str = Form(...)):
    """Authenticate admin user"""
    if username == ADMIN_USERNAME and password == ADMIN_PASSWORD:
        # In production, use proper JWT tokens
        import base64
        credentials = base64.b64encode(f"{username}:{password}".encode()).decode()
        return {"success": True, "token": f"Basic {credentials}"}
    else:
        return {"success": False, "message": "Invalid credentials"}

@app.post("/api/chat")
async def chat_endpoint(message_request: MessageRequest):
    """Handle chat messages"""
    if not bot_instance:
        raise HTTPException(status_code=500, message="Bot not initialized")
    
    response = bot_instance.get_response(message_request.message)
    return ChatResponse(
        response=response,
        timestamp=datetime.now().isoformat(),
        guest_name=message_request.guest_name
    )

@app.get("/api/admin/bookings")
async def get_bookings(request: Request):
    """Get all bookings"""
    if not verify_admin_auth(request):
        raise HTTPException(status_code=401)
    return {"bookings": bot_instance.get_bookings()}

@app.post("/api/admin/upload-document")
async def upload_document(file: UploadFile = File(...)):
    """Handle document upload and AI training"""
    if not file.filename.endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files allowed")

    try:
        # Create documents directory if it doesn't exist
        os.makedirs("documents", exist_ok=True)
        
        # Save the uploaded file
        file_path = f"documents/{file.filename}"
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        
        # Train the bot with the new document
        if bot_instance:
            bot_instance.load_pdf_documents([file_path])
            return {"success": True, "message": "Document uploaded and AI trained successfully"}
        else:
            raise HTTPException(status_code=500, detail="Bot not initialized")
            
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/admin/documents")
async def list_documents():
    """Get list of uploaded documents"""
    try:
        docs = []
        if os.path.exists("documents"):
            for file in os.listdir("documents"):
                if file.endswith('.pdf'):
                    file_path = os.path.join("documents", file)
                    docs.append({
                        "name": file,
                        "size": os.path.getsize(file_path),
                        "uploaded": os.path.getctime(file_path)
                    })
        return {"documents": docs}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "bot_initialized": bot_instance is not None,
        "timestamp": datetime.now().isoformat()
    }

# Error handlers
@app.exception_handler(404)
async def not_found_handler(request: Request, exc):
    return templates.TemplateResponse("404.html", {"request": request}, status_code=404)

@app.exception_handler(500)
async def internal_error_handler(request: Request, exc):
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error occurred"}
    )

# Development server runner
if __name__ == "__main__":
    print("🏨 Starting Hotel Concierge Web Application...")
    print("📋 Make sure you have the following structure:")
    print("   📁 templates/")
    print("   📁 static/")
    print("   📁 documents/ (optional - for PDFs)")
    print("   📄 hotel_terminal.py")
    print("\n🌟 Server will start at: http://localhost:8000")
    
    uvicorn.run(
        "main:app",  # Assuming this file is named main.py
        host="0.0.0.0",
        port=8000,
        reload=True,
        reload_dirs=[".", "templates", "static"]
    )