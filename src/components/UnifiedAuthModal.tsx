import React, { useEffect, useState } from 'react';
import { X, Lock, Mail, User as UserIcon, Eye, EyeOff } from 'lucide-react';
import type { AuthUser } from '../types';

interface UnifiedAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

type AuthMode = 'login' | 'register' | 'claim-admin';

export const UnifiedAuthModal: React.FC<UnifiedAuthModalProps> = ({
  isOpen,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [needsAdminClaim, setNeedsAdminClaim] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    fetch('/api/auth/setup-status')
      .then((res) => res.json())
      .then((data) => {
        setNeedsAdminClaim(Boolean(data?.needsAdminClaim));
      })
      .catch(() => {
        setNeedsAdminClaim(false);
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const endpoint =
        mode === 'login'
          ? '/api/auth/login'
          : mode === 'register'
            ? '/api/auth/register'
            : '/api/auth/claim-admin';

      const body =
        mode === 'login'
          ? { email, password }
          : { name, email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Une erreur est survenue.');
        setLoading(false);
        return;
      }

      setEmail('');
      setPassword('');
      setName('');
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Impossible de contacter le serveur.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#12100E]/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md bg-[#FAF8F5] border border-[#E5DFD5] rounded-xl shadow-2xl p-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute top-5 right-5 p-2 text-[#6B655D] hover:text-[#181614] rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#9A7B4F]"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-6">
          <p className="text-xs tracking-[0.18em] uppercase text-[#9A7B4F] font-medium mb-2">
            TezoBoutique
          </p>
          <h2 id="auth-modal-title" className="text-3xl font-display font-semibold text-[#181614]">
            {mode === 'login'
              ? 'Connexion à votre espace'
              : mode === 'register'
                ? 'Créer un compte client'
                : 'Configuration Administrateur'}
          </h2>
          <p className="text-sm text-[#6B655D] mt-1.5">
            {mode === 'login'
              ? 'Accès unifié client et administration sécurisé par jeton JWT.'
              : mode === 'register'
                ? 'Rejoignez la maison TezoBoutique pour suivre vos échanges et commandes.'
                : 'Initialisation unique du compte administrateur principal.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F0ECE4] rounded-lg mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'login'
                ? 'bg-[#FAF8F5] text-[#181614] shadow-xs'
                : 'text-[#6B655D] hover:text-[#181614]'
            }`}
          >
            Se connecter
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'register'
                ? 'bg-[#FAF8F5] text-[#181614] shadow-xs'
                : 'text-[#6B655D] hover:text-[#181614]'
            }`}
          >
            Nouveau client
          </button>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/25 text-xs text-[#991B1B]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {(mode === 'register' || mode === 'claim-admin') && (
            <div>
              <label className="block text-xs font-medium text-[#4A453E] mb-1.5" htmlFor="auth-name">
                Nom complet
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#8C8479] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={mode === 'claim-admin' ? 'Nom de l’administratrice' : 'Votre nom complet'}
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#DED7CB] rounded-lg text-[#181614] placeholder:text-[#A39B8E] focus:outline-none focus:border-[#9A7B4F]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#4A453E] mb-1.5" htmlFor="auth-email">
              Adresse e-mail
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#8C8479] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vous@exemple.com"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#DED7CB] rounded-lg text-[#181614] placeholder:text-[#A39B8E] focus:outline-none focus:border-[#9A7B4F]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#4A453E] mb-1.5" htmlFor="auth-password">
              Mot de passe
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#8C8479] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-[#DED7CB] rounded-lg text-[#181614] placeholder:text-[#A39B8E] focus:outline-none focus:border-[#9A7B4F]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8C8479] hover:text-[#181614]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 bg-[#181614] hover:bg-[#2C2824] disabled:opacity-60 text-[#FAF8F5] text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
          >
            {loading
              ? 'Vérification...'
              : mode === 'login'
                ? 'Connexion'
                : mode === 'register'
                  ? 'Créer mon compte'
                  : 'Initialiser le compte administrateur'}
          </button>
        </form>

        {needsAdminClaim && mode !== 'claim-admin' && (
          <div className="mt-5 pt-4 border-t border-[#E5DFD5] text-center">
            <button
              type="button"
              onClick={() => {
                setMode('claim-admin');
                setError('');
              }}
              className="text-xs text-[#6B655D] hover:text-[#9A7B4F] underline underline-offset-4 transition-colors"
            >
              Première configuration administrateur
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
