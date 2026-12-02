import React, { useEffect, useRef, useState } from 'react';
import { X, Send, MessageCircle } from 'lucide-react';
import type { AuthUser, ChatMessage } from '../types';

interface ClientChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  visitorId: string;
  currentUser: AuthUser | null;
  token: string | null;
  messages: ChatMessage[];
  wsConnected: boolean;
  onMessageSent: (msg: ChatMessage) => void;
}

export const ClientChatDrawer: React.FC<ClientChatDrawerProps> = ({
  isOpen,
  onClose,
  visitorId,
  currentUser,
  token,
  messages,
  wsConnected,
  onMessageSent,
}) => {
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  if (!isOpen) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setError('');
    setSending(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/messages', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          visitorId,
          senderName: currentUser ? currentUser.name : senderName.trim(),
          senderEmail: currentUser ? currentUser.email : senderEmail.trim(),
          content: text.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Impossible d’envoyer le message.');
        return;
      }
      if (data?.message) {
        onMessageSent(data.message);
      }
      setText('');
    } catch {
      setError('Erreur réseau.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#12100E]/45 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#FAF8F5] h-full border-l border-[#E5DFD5] flex flex-col shadow-2xl">
        <div className="px-6 py-5 border-b border-[#E5DFD5] bg-[#181614] text-[#FAF8F5] flex items-center justify-between">
          <div>
            <h2 className="text-xl font-display font-semibold">Conciergerie TezoBoutique</h2>
            <p className="text-xs text-[#C7BFA9] flex items-center gap-2 mt-0.5">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  wsConnected ? 'bg-[#22C55E]' : 'bg-[#9A7B4F]'
                }`}
              />
              {wsConnected ? 'Messagerie directe connectée' : 'Messagerie synchronisée'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la messagerie"
            className="p-2 text-[#C7BFA9] hover:text-white rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {messages.length === 0 ? (
            <div className="py-12 text-center space-y-2.5">
              <MessageCircle className="w-9 h-9 text-[#9A7B4F] mx-auto" />
              <p className="text-sm font-medium text-[#181614]">
                Écrivez directement à l’atelier TezoBoutique
              </p>
              <p className="text-xs text-[#6B655D] max-w-xs mx-auto leading-relaxed">
                Posez vos questions sur nos sacs à main, pointures disponibles ou commandes sur mesure.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isAdmin = msg.sender_role === 'admin';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isAdmin ? 'items-start' : 'items-end'}`}
                >
                  <span className="text-[11px] text-[#8C8479] mb-1 px-1">
                    {isAdmin ? 'TezoBoutique' : msg.sender_name}
                  </span>
                  <div
                    className={`max-w-[82%] px-4 py-2.5 rounded-xl text-sm leading-relaxed ${
                      isAdmin
                        ? 'bg-white border border-[#E5DFD5] text-[#181614]'
                        : 'bg-[#181614] text-[#FAF8F5]'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSend} className="p-4 border-t border-[#E5DFD5] bg-white space-y-2.5">
          {!currentUser && messages.length === 0 && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Votre nom"
                className="px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
              />
              <input
                type="email"
                value={senderEmail}
                onChange={(e) => setSenderEmail(e.target.value)}
                placeholder="E-mail (optionnel)"
                className="px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
              />
            </div>
          )}

          {error && <p className="text-xs text-[#DC2626]">{error}</p>}

          <div className="flex gap-2">
            <input
              type="text"
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Écrire un message..."
              className="flex-1 px-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
            />
            <button
              type="submit"
              disabled={sending}
              aria-label="Envoyer"
              className="px-4 py-2.5 bg-[#9A7B4F] hover:bg-[#82663F] disabled:opacity-50 text-white rounded-lg transition-colors flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
