import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';

// ── Configuration ───────────────────────────────────────────────────────────

const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '';
const GROQ_MODEL = import.meta.env.VITE_GROQ_MODEL || 'llama-3.3-70b-versatile';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEMO_MODE = !GROQ_API_KEY;
const WIFI_API_BASE = 'http://localhost:3001/api';

const SYSTEM_PROMPT_BASE = `You are a helpful network assistant for a campus Wi-Fi monitoring system.

Your role:
- Explain Wi-Fi performance data in simple terms
- Identify issues and suggest practical fixes
- Help non-technical users understand network status

Guidelines:
- Be concise and use bullet points
- Avoid technical jargon
- Focus on actionable advice
- Use tables for comparisons when helpful
`;

// Fetch live Wi-Fi data for context
async function buildSystemPrompt() {
    try {
        const res = await fetch(`${WIFI_API_BASE}/summary`);
        if (!res.ok) return SYSTEM_PROMPT_BASE;
        const data = await res.json();

        return SYSTEM_PROMPT_BASE + `

CURRENT NETWORK STATUS:
- Connected: ${data.connected ? 'Yes' : 'No'}
- Network: ${data.ssid}
- Signal: ${data.currentSignal}%
- Download: ${data.rxRate} Mbps
- Upload: ${data.txRate} Mbps
- Recent Issues: ${data.recentAnomalies?.length || 0}
`;
    } catch {
        return SYSTEM_PROMPT_BASE;
    }
}

// ── Suggested Questions ─────────────────────────────────────────────────────

const SUGGESTED_QUERIES = [
    { text: "Why is Wi-Fi slow in my area?" },
    { text: "Show peak usage hours" },
    { text: "Which area needs more routers?" },
    { text: "How can I improve my connection?" },
    { text: "Are there any current issues?" },
    { text: "How many devices are connected?" },
];

// ── Demo Responses ──────────────────────────────────────────────────────────

const DEMO_RESPONSES = {
    default: `Here's a quick summary of the network:

**Current Status:**
- All systems are operating normally
- Average signal strength: 78%
- No critical issues detected

**Quick Tips:**
- Move closer to router for better signal
- Avoid peak hours (12-2 PM) for faster speeds
- Check if too many devices are connected`,

    slow: `**Why Your Wi-Fi Might Be Slow:**

- **High usage period** — Many users online simultaneously
- **Distance from router** — Signal weakens with distance
- **Physical barriers** — Walls and floors reduce signal

**Quick Fixes:**
1. Move closer to the access point
2. Disconnect unused devices
3. Try a different location
4. Wait for off-peak hours`,

    peak: `**Peak Usage Hours (Today):**

| Time | Usage Level | Recommendation |
|------|-------------|----------------|
| 9-11 AM | High | Avoid large downloads |
| 12-2 PM | Very High | Expect slower speeds |
| 3-5 PM | High | Plan accordingly |
| 7-9 PM | Medium | Better performance |

**Best Times for Large Downloads:**
- Before 8 AM
- After 10 PM`,

    improve: `**How to Improve Your Connection:**

1. **Check your location**
   - Stay within 30 feet of access point
   - Avoid corners and basement areas

2. **Reduce interference**
   - Keep away from microwaves
   - Avoid crowded Wi-Fi channels

3. **Optimize your device**
   - Close unused apps
   - Restart your device
   - Update Wi-Fi drivers

4. **Best areas on campus:**
   - Library main floor
   - Student center
   - Open study areas`,

    issues: `**Current Network Status:**

✓ All access points online
✓ No critical issues detected
✓ Bandwidth within normal range

**Recent Events:**
- Minor signal fluctuation at 2:30 PM (resolved)
- Routine maintenance completed overnight

**No action required at this time.**`,
};

function getDemoResponse(message) {
    const lower = message.toLowerCase();
    if (lower.includes('slow') || lower.includes('why'))
        return DEMO_RESPONSES.slow;
    if (lower.includes('peak') || lower.includes('hour') || lower.includes('busy'))
        return DEMO_RESPONSES.peak;
    if (lower.includes('improve') || lower.includes('better') || lower.includes('fix'))
        return DEMO_RESPONSES.improve;
    if (lower.includes('issue') || lower.includes('problem') || lower.includes('status'))
        return DEMO_RESPONSES.issues;
    return DEMO_RESPONSES.default;
}

// ── Component ───────────────────────────────────────────────────────────────

function ChatInterface() {
    const [messages, setMessages] = useState([]);
    const [inputValue, setInputValue] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef(null);
    const textareaRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages, isLoading]);

    const sendMessage = async (overrideMessage) => {
        const messageText = overrideMessage || inputValue.trim();
        if (!messageText) return;

        const userMessage = { role: 'user', content: messageText };
        setMessages((prev) => [...prev, userMessage]);
        setInputValue('');
        setIsLoading(true);

        if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
        }

        try {
            let assistantContent;

            if (DEMO_MODE) {
                await new Promise((r) => setTimeout(r, 600 + Math.random() * 800));
                assistantContent = getDemoResponse(messageText);
            } else {
                const systemPrompt = await buildSystemPrompt();
                const apiMessages = [
                    { role: 'system', content: systemPrompt },
                    ...messages.map(({ role, content }) => ({ role, content })),
                    { role: 'user', content: messageText },
                ];

                const response = await fetch(GROQ_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${GROQ_API_KEY}`,
                    },
                    body: JSON.stringify({
                        model: GROQ_MODEL,
                        messages: apiMessages,
                        max_tokens: 1024,
                        temperature: 0.7,
                    }),
                });

                if (!response.ok) {
                    throw new Error(`API error: ${response.status}`);
                }

                const data = await response.json();
                assistantContent = data.choices?.[0]?.message?.content || 'Sorry, I received an empty response.';
            }

            setMessages((prev) => [
                ...prev,
                { role: 'assistant', content: assistantContent },
            ]);
        } catch (error) {
            setMessages((prev) => [
                ...prev,
                {
                    role: 'assistant',
                    content: `I couldn't process that request. Please try again.\n\nError: ${error.message}`,
                },
            ]);
        } finally {
            setIsLoading(false);
        }
    };

    const handleKeyPress = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const handleInput = (e) => {
        setInputValue(e.target.value);
        e.target.style.height = 'auto';
        e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
    };

    return (
        <div className="chat-container">
            {/* ── Header ──────────────────────────────────────────── */}
            <div className="chat-header">
                <h2>Ask the Network Assistant</h2>
                <p>
                    Get help understanding your network status and troubleshooting issues
                    {DEMO_MODE && ' • Demo Mode'}
                </p>
            </div>

            {/* ── Messages ────────────────────────────────────────── */}
            <div className="messages-container">
                {messages.length === 0 ? (
                    <div className="welcome-section">
                        <div className="welcome-icon">?</div>
                        <div className="welcome-title">How can I help?</div>
                        <div className="welcome-subtitle">
                            Ask me anything about the campus network — connection issues,
                            performance tips, or usage patterns.
                        </div>
                        <div className="suggestions-grid">
                            {SUGGESTED_QUERIES.map((query, idx) => (
                                <button
                                    key={idx}
                                    className="suggestion-chip"
                                    onClick={() => sendMessage(query.text)}
                                >
                                    {query.text}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : (
                    messages.map((msg, idx) => (
                        <div key={idx} className={`message ${msg.role}`}>
                            <div className="message-content">
                                {msg.role === 'assistant' ? (
                                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                                ) : (
                                    msg.content
                                )}
                            </div>
                        </div>
                    ))
                )}

                {isLoading && (
                    <div className="message assistant">
                        <div className="message-content typing-indicator">
                            <span></span>
                            <span></span>
                            <span></span>
                        </div>
                    </div>
                )}

                <div ref={messagesEndRef} />
            </div>

            {/* ── Input Area ──────────────────────────────────────── */}
            <div className="input-container">
                <textarea
                    ref={textareaRef}
                    value={inputValue}
                    onChange={handleInput}
                    onKeyDown={handleKeyPress}
                    placeholder="Type your question here..."
                    rows="1"
                    disabled={isLoading}
                />
                <button onClick={() => sendMessage()} disabled={isLoading || !inputValue.trim()}>
                    {isLoading ? 'Sending...' : 'Send'}
                </button>
            </div>
        </div>
    );
}

export default ChatInterface;
