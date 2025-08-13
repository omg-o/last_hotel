import os
import json
import sqlite3
from typing import List, Dict, Any, Optional
from datetime import datetime
import sys

# Basic imports that should work
try:
    from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
    from langchain_core.messages import HumanMessage, SystemMessage, AIMessage
    LANGCHAIN_AVAILABLE = True
except ImportError:
    LANGCHAIN_AVAILABLE = False
    print("Warning: LangChain packages not properly installed")

# Alternative PDF processing without langchain_community
try:
    import PyPDF2
    PYPDF2_AVAILABLE = True
except ImportError:
    PYPDF2_AVAILABLE = False
    print("Warning: PyPDF2 not installed")

# Google Sheets
try:
    import gspread
    from google.oauth2.service_account import Credentials
    GSPREAD_AVAILABLE = True
except ImportError:
    GSPREAD_AVAILABLE = False
    print("Warning: gspread not installed")

# Simple Wikipedia search alternative
try:
    import requests
    REQUESTS_AVAILABLE = True
except ImportError:
    REQUESTS_AVAILABLE = False
    print("Warning: requests not installed")

class SimplePDFLoader:
    """Simple PDF loader without langchain dependencies"""
    
    def __init__(self, file_path: str):
        self.file_path = file_path
    
    def load(self) -> List[Dict[str, Any]]:
        """Load PDF and return text content"""
        if not PYPDF2_AVAILABLE:
            return []
        
        documents = []
        try:
            with open(self.file_path, 'rb') as file:
                pdf_reader = PyPDF2.PdfReader(file)
                text = ""
                for page in pdf_reader.pages:
                    text += page.extract_text() + "\n"
                
                documents.append({
                    'page_content': text,
                    'metadata': {'source': self.file_path}
                })
        except Exception as e:
            print(f"Error loading PDF {self.file_path}: {e}")
        
        return documents

class SimpleTextSplitter:
    """Simple text splitter without langchain dependencies"""
    
    def __init__(self, chunk_size: int = 500, chunk_overlap: int = 50):
        self.chunk_size = chunk_size
        self.chunk_overlap = chunk_overlap
    
    def split_documents(self, documents: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Split documents into chunks"""
        chunks = []
        
        for doc in documents:
            text = doc['page_content']
            metadata = doc['metadata']
            
            # Simple sentence-based splitting
            sentences = text.replace('\n', ' ').split('. ')
            
            current_chunk = ""
            for sentence in sentences:
                if len(current_chunk + sentence) < self.chunk_size:
                    current_chunk += sentence + ". "
                else:
                    if current_chunk:
                        chunks.append({
                            'page_content': current_chunk.strip(),
                            'metadata': metadata
                        })
                    current_chunk = sentence + ". "
            
            # Add remaining chunk
            if current_chunk:
                chunks.append({
                    'page_content': current_chunk.strip(),
                    'metadata': metadata
                })
        
        return chunks

class SimpleWikipediaRetriever:
    """Simple Wikipedia search without langchain dependencies"""
    
    def __init__(self):
        self.base_url = "https://en.wikipedia.org/api/rest_v1/page/summary/"
    
    def search(self, query: str) -> List[Dict[str, Any]]:
        """Search Wikipedia for information"""
        if not REQUESTS_AVAILABLE:
            return []
        
        try:
            # Simple Wikipedia search
            search_url = f"https://en.wikipedia.org/w/api.php"
            params = {
                'action': 'query',
                'format': 'json',
                'list': 'search',
                'srsearch': query,
                'srlimit': 2
            }
            
            response = requests.get(search_url, params=params, timeout=10)
            data = response.json()
            
            results = []
            if 'query' in data and 'search' in data['query']:
                for item in data['query']['search'][:2]:
                    # Get page summary
                    title = item['title']
                    summary_response = requests.get(
                        f"{self.base_url}{title}",
                        timeout=10
                    )
                    
                    if summary_response.status_code == 200:
                        summary_data = summary_response.json()
                        results.append({
                            'page_content': summary_data.get('extract', '')[:1000],
                            'metadata': {'source': 'Wikipedia', 'title': title}
                        })
            
            return results
            
        except Exception as e:
            print(f"Wikipedia search error: {e}")
            return []

class HotelConciergeBot:
    def __init__(self, gemini_api_key: str, google_sheets_credentials: Optional[str] = None):
        """
        Initialize the Hotel Concierge Bot
        
        Args:
            gemini_api_key: Google Gemini API key
            google_sheets_credentials: Path to Google Sheets service account JSON
        """
        self.gemini_api_key = gemini_api_key
        self.google_sheets_credentials = google_sheets_credentials
        
        # Initialize conversation history
        self.conversation_history = []
        
        # Initialize database
        self.init_database()
        
        # Initialize LangChain components
        self.init_langchain_components()
        
        # Initialize simple components
        self.pdf_documents = []
        self.wikipedia_retriever = SimpleWikipediaRetriever()
        
        # Initialize Google Sheets client
        self.sheets_client = self.init_google_sheets() if GSPREAD_AVAILABLE else None
        
    def init_database(self):
        """Initialize SQLite database for storing bookings and tasks"""
        self.conn = sqlite3.connect('hotel_bookings.db', check_same_thread=False)
        cursor = self.conn.cursor()
        
        # Create tables
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guest_name TEXT NOT NULL,
                service_type TEXT NOT NULL,
                details TEXT,
                booking_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                status TEXT DEFAULT 'pending'
            )
        ''')
        
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_description TEXT NOT NULL,
                assigned_to TEXT,
                priority TEXT DEFAULT 'medium',
                created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                status TEXT DEFAULT 'pending'
            )
        ''')
        
        self.conn.commit()
    
    def init_langchain_components(self):
        """Initialize LangChain components"""
        if not LANGCHAIN_AVAILABLE:
            print("LangChain not available - using fallback mode")
            self.llm = None
            return
        
        try:
            # Initialize Gemini Flash 1.5 model
            self.llm = ChatGoogleGenerativeAI(
                model="gemini-1.5-flash",
                google_api_key=self.gemini_api_key,
                temperature=0.7
            )
            
            print("âœ“ Gemini Flash 1.5 initialized successfully")
            
        except Exception as e:
            print(f"Error initializing Gemini Flash 1.5: {e}")
            self.llm = None
    
    def init_google_sheets(self):
        """Initialize Google Sheets client"""
        if not self.google_sheets_credentials or not GSPREAD_AVAILABLE:
            return None
            
        try:
            scope = ['https://spreadsheets.google.com/feeds',
                    'https://www.googleapis.com/auth/drive']
            
            creds = Credentials.from_service_account_file(
                self.google_sheets_credentials, scopes=scope)
            return gspread.authorize(creds)
        except Exception as e:
            print(f"Google Sheets initialization failed: {e}")
            return None
    
    def load_pdf_documents(self, pdf_paths: List[str]):
        """Load and process PDF documents using simple loader"""
        documents = []
        
        for pdf_path in pdf_paths:
            try:
                if os.path.exists(pdf_path):
                    loader = SimplePDFLoader(pdf_path)
                    docs = loader.load()
                    documents.extend(docs)
                    print(f"âœ“ Loaded {pdf_path}")
                else:
                    print(f"Warning: {pdf_path} not found")
            except Exception as e:
                print(f"Error loading {pdf_path}: {e}")
        
        if not documents:
            print("No PDF documents loaded")
            return
        
        try:
            # Split documents into chunks
            text_splitter = SimpleTextSplitter(chunk_size=500, chunk_overlap=50)
            splits = text_splitter.split_documents(documents)
            
            # Store document chunks
            self.pdf_documents = splits
            
            print(f"âœ“ Loaded {len(splits)} document chunks")
            
        except Exception as e:
            print(f"Error processing PDF documents: {e}")
    
    def create_dynamic_prompt(self, human_question: str) -> str:
        """Create dynamic prompt with conversation history and role"""
        
        # Get last 10 messages from conversation history
        recent_history = self.conversation_history[-20:]
        
        history_text = ""
        for msg in recent_history:
            if msg['role'] == 'human':
                history_text += f"Guest: {msg['content']}\n"
            elif msg['role'] == 'assistant':
                history_text += f"Concierge: {msg['content']}\n"
        
        # Role prompt - emphasizing brevity and human-like responses
        role_prompt = """
        You are a friendly, warm hotel concierge. Speak naturally and conversationally like a helpful friend.
        
        CRITICAL RULES:
        - Keep ALL responses under 50 words maximum (unless it's a true emergency)
        - Be warm, personal, and human-like
        - Use casual, friendly language - not formal or robotic
        - Get straight to the point
        - Sound like you're genuinely excited to help
        - Use contractions (I'll, we're, you'll) and natural speech patterns
        """
        
        # Combine into dynamic prompt with strict word limit
        dynamic_prompt = f"""
        {role_prompt}
        
        RECENT CONVERSATION:
        {history_text}
        
        GUEST SAYS: {human_question}
        
        Respond warmly and helpfully in under 50 words. Be conversational and friendly, not formal. 
        Only exceed 50 words if it's a genuine emergency or safety issue.
        """
        
        return dynamic_prompt
    
    def update_database(self, booking_info: Dict[str, Any], is_task: bool = False):
        """Update database with booking or task information"""
        cursor = self.conn.cursor()
        
        try:
            if is_task:
                cursor.execute('''
                    INSERT INTO tasks (task_description, assigned_to, priority)
                    VALUES (?, ?, ?)
                ''', (
                    booking_info.get('description', ''),
                    booking_info.get('assigned_to', 'Front Desk'),
                    booking_info.get('priority', 'medium')
                ))
            else:
                cursor.execute('''
                    INSERT INTO bookings (guest_name, service_type, details)
                    VALUES (?, ?, ?)
                ''', (
                    booking_info.get('guest_name', 'Guest'),
                    booking_info.get('service_type', ''),
                    booking_info.get('details', '')
                ))
            
            self.conn.commit()
            return True
        except Exception as e:
            print(f"Database update error: {e}")
            return False
    
    def update_google_sheets(self, data: Dict[str, Any], sheet_name: str = "Hotel_Bookings"):
        """Update Google Sheets with booking/task data"""
        if not self.sheets_client:
            return False
        
        try:
            # Open the spreadsheet (create if doesn't exist)
            try:
                sheet = self.sheets_client.open(sheet_name).sheet1
            except gspread.SpreadsheetNotFound:
                sheet = self.sheets_client.create(sheet_name).sheet1
                # Add headers
                sheet.append_row(['Timestamp', 'Type', 'Guest/Task', 'Details', 'Status'])
            
            # Add data
            row_data = [
                datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                data.get('type', 'booking'),
                data.get('guest_name', data.get('task_description', '')),
                data.get('details', ''),
                'pending'
            ]
            
            sheet.append_row(row_data)
            return True
            
        except Exception as e:
            print(f"Google Sheets update error: {e}")
            return False
    
    def detect_booking_or_task(self, text: str) -> Dict[str, Any]:
        """Detect if the message contains booking request or task assignment"""
        booking_keywords = ['book', 'reserve', 'schedule', 'arrange', 'order']
        task_keywords = ['task', 'assign', 'please do', 'can you', 'need you to']
        
        text_lower = text.lower()
        
        result = {
            'is_booking': any(keyword in text_lower for keyword in booking_keywords),
            'is_task': any(keyword in text_lower for keyword in task_keywords),
            'detected_service': None,
            'details': text
        }
        
        # Extract service type for bookings
        services = ['restaurant', 'spa', 'room service', 'transport', 'tour', 'tickets']
        for service in services:
            if service in text_lower:
                result['detected_service'] = service
                break
        
        return result
    
    def search_documents(self, query: str) -> List[Dict[str, Any]]:
        """Search PDF documents and return relevant chunks"""
        if not self.pdf_documents:
            return []
        
        try:
            # Simple keyword-based search
            query_words = query.lower().split()
            results = []
            
            for doc in self.pdf_documents:
                content_lower = doc['page_content'].lower()
                score = sum(1 for word in query_words if word in content_lower)
                
                if score > 0:
                    results.append({
                        'content': doc['page_content'],
                        'source': doc['metadata'],
                        'score': score
                    })
            
            # Sort by relevance score
            results.sort(key=lambda x: x['score'], reverse=True)
            return results[:2]  # Return top 2 results
            
        except Exception as e:
            print(f"Document search error: {e}")
            return []
    
    def search_wikipedia(self, query: str) -> List[Dict[str, Any]]:
        """Search Wikipedia for general information"""
        try:
            docs = self.wikipedia_retriever.search(query)
            return [{"content": doc['page_content'], "source": "Wikipedia"} for doc in docs]
        except Exception as e:
            print(f"Wikipedia search error: {e}")
            return []
    
    def generate_fallback_response(self, human_message: str) -> str:
        """Generate a short, human-like response without LangChain (fallback mode)"""
        message_lower = human_message.lower()
        
        if any(word in message_lower for word in ['hello', 'hi', 'good morning', 'good afternoon']):
            return "Hey there! Great to see you. How can I help make your day amazing?"
        elif any(word in message_lower for word in ['book', 'reserve', 'schedule']):
            return "Absolutely! I'd love to help you book that. Let me get that sorted for you right away."
        elif any(word in message_lower for word in ['thank', 'thanks']):
            return "You're so welcome! Anything else I can do to make your stay perfect?"
        elif any(word in message_lower for word in ['bye', 'goodbye', 'see you']):
            return "Take care! Hope to see you again soon. Have an awesome day!"
        else:
            return f"I'd be happy to help with that! Let me check on {human_message[:20]}... for you."
    
    def process_message(self, human_message: str, guest_name: str = "Valued Guest") -> str:
        """Process human message and generate response"""
        
        # Add human message to history
        self.conversation_history.append({
            'role': 'human',
            'content': human_message,
            'timestamp': datetime.now()
        })
        
        # Detect booking or task
        booking_detection = self.detect_booking_or_task(human_message)
        
        # Search relevant information
        pdf_results = self.search_documents(human_message)
        wiki_results = []
        
        # If no relevant PDF content found, search Wikipedia
        if not pdf_results:
            wiki_results = self.search_wikipedia(human_message)
        
        # Prepare context from retrieved documents
        context = ""
        if pdf_results:
            context += "Relevant hotel information:\n"
            for result in pdf_results:
                context += f"- {result['content'][:200]}...\n"
        
        if wiki_results:
            context += "\nGeneral information:\n"
            for result in wiki_results:
                context += f"- {result['content'][:200]}...\n"
        
        # Generate response
        try:
            if self.llm:
                # Use LangChain if available
                dynamic_prompt = self.create_dynamic_prompt(human_message)
                final_prompt = f"{dynamic_prompt}\n\nRELEVANT INFORMATION:\n{context}\n\nPlease provide a comprehensive response as the Chief Concierge."
                
                messages = [HumanMessage(content=final_prompt)]
                response = self.llm.invoke(messages).content
            else:
                # Use fallback response
                response = self.generate_fallback_response(human_message)
                if context:
                    response += f"\n\nAdditional information: {context[:300]}..."
            
            # Handle booking or task if detected
            if booking_detection['is_booking'] or booking_detection['is_task']:
                booking_info = {
                    'guest_name': guest_name,
                    'service_type': booking_detection.get('detected_service', 'general'),
                    'details': human_message,
                    'type': 'task' if booking_detection['is_task'] else 'booking'
                }
                
                # Update database
                self.update_database(booking_info, booking_detection['is_task'])
                
                # Update Google Sheets
                self.update_google_sheets(booking_info)
                
                response += f"\n\nâœ“ I have recorded your {'task' if booking_detection['is_task'] else 'booking'} request and will ensure it's handled promptly."
            
            # Add AI response to history
            self.conversation_history.append({
                'role': 'assistant',
                'content': response,
                'timestamp': datetime.now()
            })
            
            return response
            
        except Exception as e:
            error_response = f"I apologize, but I encountered an issue processing your request. Please allow me a moment to assist you properly. Error: {str(e)}"
            return error_response
    
    def get_booking_history(self) -> List[Dict[str, Any]]:
        """Get booking history from database"""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM bookings ORDER BY booking_date DESC LIMIT 10')
        
        columns = [description[0] for description in cursor.description]
        bookings = []
        
        for row in cursor.fetchall():
            bookings.append(dict(zip(columns, row)))
        
        return bookings
    
    def get_task_history(self) -> List[Dict[str, Any]]:
        """Get task history from database"""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM tasks ORDER BY created_date DESC LIMIT 10')
        
        columns = [description[0] for description in cursor.description]
        tasks = []
        
        for row in cursor.fetchall():
            tasks.append(dict(zip(columns, row)))
        
        return tasks

# Example usage and testing
def main():
    print("ðŸ¨ Hotel Concierge Bot - Initializing...")
    
    # Check for API key
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "AIzaSyA-yZteU_dlM4WtNuJjPQt8iK9mXdHfWMQ")
    GOOGLE_SHEETS_CREDS = None  # Optional
    
    if GEMINI_API_KEY == "your-gemini-api-key-here":
        print("âš ï¸  No GEMINI_API_KEY found. Running in basic mode.")
        print("   To enable AI features, set your API key as an environment variable:")
        print("   set GEMINI_API_KEY=your_actual_api_key")
        
        # Ask user if they want to continue
        choice = input("\nContinue in basic mode? (y/n): ").lower()
        if choice != 'y':
            return
    
    try:
        bot = HotelConciergeBot(
            gemini_api_key=GEMINI_API_KEY,
            google_sheets_credentials=GOOGLE_SHEETS_CREDS
        )
        
        print("âœ“ Bot initialized successfully!")
        print("\nðŸ¨ Welcome! I'm your Chief Concierge. How may I assist you today?")
        print("\nCommands:")
        print("- Type your questions or requests normally")
        print("- Type 'history' to see recent bookings")
        print("- Type 'quit', 'exit', or 'bye' to end")
        
        # Interactive chat loop
        while True:
            try:
                user_input = input("\nðŸ‘¤ Guest: ").strip()
                
                if user_input.lower() in ['quit', 'exit', 'bye']:
                    print("ðŸ¨ Thank you for staying with us. Have a wonderful day!")
                    break
                
                if user_input.lower() == 'history':
                    print("\nðŸ“‹ Recent Bookings:")
                    bookings = bot.get_booking_history()
                    if bookings:
                        for booking in bookings[:5]:
                            print(f"   â€¢ {booking['service_type']}: {booking['details'][:50]}...")
                    else:
                        print("   No recent bookings found.")
                    continue
                
                if not user_input:
                    continue
                
                # Process the message
                print("ðŸ¨ Chief Concierge: ", end="", flush=True)
                response = bot.process_message(user_input, "Valued Guest")
                print(response)
                
            except KeyboardInterrupt:
                print("\nðŸ¨ Thank you for your visit. Goodbye!")
                break
            except Exception as e:
                print(f"\nðŸ¨ I apologize for the inconvenience. Please try again. Error: {e}")
    
    except Exception as e:
        print(f"âŒ Failed to initialize bot: {e}")
        print("\nTroubleshooting:")
        print("1. Install basic requirements: pip install requests")
        print("2. For full features: pip install langchain-google-genai")
        print("3. Set your Google API key as environment variable")

if __name__ == "__main__":
    main()