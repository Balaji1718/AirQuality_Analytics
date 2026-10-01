import React from "react";
import ReactMarkdown from "react-markdown";

export default function AssistantModal({
  isOpen,
  onClose,
  messages,
  input,
  onInputChange,
  onSend,
  isLoading
}) {
  if (!isOpen) return null;

  return (
    <div className="assistant-panel" role="dialog" aria-label="BreatheSmart AI Assistant">
      <div className="assistant-panel-header">
        <div>
          <div className="assistant-panel-title">BreatheSmart AI Assistant</div>
          <div className="assistant-panel-subtitle">Ask questions about air quality and the app</div>
        </div>
        <button className="assistant-close-btn" onClick={onClose} type="button" aria-label="Close assistant">
          ×
        </button>
      </div>

      <div className="assistant-context">
        <div>OpenRouter assistant for general and app-related questions.</div>
      </div>

      <div className="assistant-messages">
        {messages.map((message, index) => (
          <div className={`assistant-message ${message.role}`} key={`${message.role}-${index}`}>
            <div className="assistant-message-bubble">
              <div className="assistant-message-source">
                {message.role === "user" ? "👤 You" : "🤖 BreatheSmart Assistant"}
              </div>
              <div className="assistant-message-content">
                {message.role === "user" ? (
                  message.content
                ) : (
                  <ReactMarkdown
                    components={{
                      p: ({ children }) => <p style={{ margin: '8px 0', lineHeight: '1.6' }}>{children}</p>,
                      strong: ({ children }) => <strong style={{ fontWeight: 600 }}>{children}</strong>,
                      em: ({ children }) => <em style={{ fontStyle: 'italic' }}>{children}</em>,
                      ul: ({ children }) => <ul style={{ marginLeft: '16px', margin: '8px 0' }}>{children}</ul>,
                      ol: ({ children }) => <ol style={{ marginLeft: '16px', margin: '8px 0' }}>{children}</ol>,
                      li: ({ children }) => <li style={{ marginBottom: '4px', lineHeight: '1.5' }}>{children}</li>,
                      h1: ({ children }) => <h3 style={{ margin: '10px 0 5px 0', fontSize: '1.1em', fontWeight: 600 }}>{children}</h3>,
                      h2: ({ children }) => <h4 style={{ margin: '10px 0 5px 0', fontSize: '1.05em', fontWeight: 600 }}>{children}</h4>,
                      h3: ({ children }) => <h5 style={{ margin: '8px 0 4px 0', fontSize: '1em', fontWeight: 600 }}>{children}</h5>,
                    }}
                  >
                    {message.content}
                  </ReactMarkdown>
                )}
              </div>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="assistant-message assistant">
            <div className="assistant-message-bubble assistant-loading">Thinking...</div>
          </div>
        )}
      </div>

      <div className="assistant-input-row">
        <input
          value={input}
          onChange={e => onInputChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder="Ask a question about the app or air quality..."
          disabled={isLoading}
        />
        <button type="button" onClick={onSend} disabled={isLoading || !input.trim()}>
          Send
        </button>
      </div>
    </div>
  );
}
