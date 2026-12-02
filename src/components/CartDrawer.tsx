import React, { useState } from 'react';
import { X, Trash2, CheckCircle2, ShoppingBag } from 'lucide-react';
import type { CartItem } from '../types';
import { formatPrice } from './ProductDetailModal';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQty: (productId: number, delta: number) => void;
  onRemove: (productId: number) => void;
  onOrderSuccess: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  items,
  onClose,
  onUpdateQty,
  onRemove,
  onOrderSuccess,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedCode, setConfirmedCode] = useState<string | null>(null);

  if (!isOpen) return null;

  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerAddress,
          items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Impossible de valider la commande.');
        return;
      }
      setConfirmedCode(data.orderCode);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      onOrderSuccess();
    } catch {
      setError('Erreur réseau lors de la commande.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#12100E]/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#FAF8F5] h-full border-l border-[#E5DFD5] flex flex-col justify-between shadow-2xl">
        <div className="px-6 py-5 border-b border-[#E5DFD5] flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-display font-semibold text-[#181614]">Votre Panier</h2>
            <p className="text-xs text-[#6B655D]">{items.length} référence(s) sélectionnée(s)</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmedCode(null);
              onClose();
            }}
            aria-label="Fermer le panier"
            className="p-2 text-[#6B655D] hover:text-[#181614] rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {confirmedCode ? (
            <div className="p-6 rounded-xl bg-white border border-[#E5DFD5] text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto" />
              <h3 className="text-xl font-display font-semibold text-[#181614]">
                Commande {confirmedCode} confirmée
              </h3>
              <p className="text-sm text-[#6B655D]">
                Merci pour votre confiance. Notre équipe prépare votre colis et vous contactera par téléphone pour la livraison.
              </p>
              <button
                type="button"
                onClick={() => {
                  setConfirmedCode(null);
                  onClose();
                }}
                className="mt-2 px-5 py-2.5 bg-[#181614] text-white text-xs font-medium rounded-lg"
              >
                Continuer mes achats
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-[#B8AFA0] mx-auto" />
              <p className="text-sm text-[#6B655D]">Votre panier TezoBoutique est vide.</p>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.product.id}
                className="flex gap-4 p-3.5 bg-white border border-[#EBE5DB] rounded-xl"
              >
                <img
                  src={item.product.image_url}
                  alt={item.product.name}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-cover rounded-lg bg-[#EFECE6] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-[#9A7B4F] uppercase tracking-wider">
                    {item.product.category}
                  </p>
                  <p className="text-sm font-medium text-[#181614] truncate">{item.product.name}</p>
                  <p className="text-xs font-mono tabular-nums text-[#4A453E] mt-1">
                    {formatPrice(item.product.price * item.quantity, item.product.currency)}
                  </p>
                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center border border-[#DED7CB] rounded-md">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.product.id, -1)}
                        className="px-2 py-0.5 text-xs hover:bg-[#F3EFEA]"
                      >
                        -
                      </button>
                      <span className="px-2.5 text-xs font-mono tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.product.id, 1)}
                        className="px-2 py-0.5 text-xs hover:bg-[#F3EFEA]"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemove(item.product.id)}
                      aria-label="Retirer l'article"
                      className="text-[#8C8479] hover:text-[#DC2626] p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && !confirmedCode && (
          <form onSubmit={handleCheckout} className="p-6 border-t border-[#E5DFD5] bg-white space-y-3">
            <div className="flex items-center justify-between text-sm pb-2 border-b border-[#F0ECE4]">
              <span className="text-[#6B655D]">Total à la livraison</span>
              <span className="text-base font-mono tabular-nums font-semibold text-[#181614]">
                {formatPrice(subtotal)}
              </span>
            </div>

            {error && <p className="text-xs text-[#DC2626]">{error}</p>}

            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nom complet"
              className="w-full px-3.5 py-2 text-xs bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
            />
            <input
              type="tel"
              required
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Téléphone (ex: +237 6...)"
              className="w-full px-3.5 py-2 text-xs bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
            />
            <input
              type="text"
              required
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Quartier / Adresse de livraison"
              className="w-full px-3.5 py-2 text-xs bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-[#181614] hover:bg-[#2C2824] disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors"
            >
              {submitting ? 'Confirmation en cours...' : 'Commander (Paiement à la livraison)'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
