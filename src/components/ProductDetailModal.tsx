import React, { useEffect, useState } from 'react';
import { X, ShoppingBag, MessageSquare, Send } from 'lucide-react';
import type { AuthUser, Product, ProductComment } from '../types';

interface ProductDetailModalProps {
  product: Product | null;
  currentUser: AuthUser | null;
  token: string | null;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number) => void;
}

export function formatPrice(price: number, currency = 'FCFA'): string {
  return `${price.toLocaleString('fr-FR')} ${currency}`;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  currentUser,
  token,
  onClose,
  onAddToCart,
}) => {
  const [comments, setComments] = useState<ProductComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [authorName, setAuthorName] = useState('');
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (!product) return;
    setQuantity(1);
    setImgError(false);
    setLoadingComments(true);
    fetch(`/api/products/${product.id}`)
      .then((res) => res.json())
      .then((data) => {
        setComments(Array.isArray(data?.comments) ? data.comments : []);
      })
      .catch(() => setComments([]))
      .finally(() => setLoadingComments(false));
  }, [product]);

  if (!product) return null;

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`/api/products/${product.id}/comments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          author_name: currentUser ? currentUser.name : authorName.trim() || 'Cliente TezoBoutique',
          content: commentText.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data?.comment) {
        setComments((prev) => [data.comment, ...prev]);
        setCommentText('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#12100E]/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-[#FAF8F5] border border-[#E5DFD5] rounded-xl shadow-2xl grid grid-cols-1 lg:grid-cols-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer la fiche article"
          className="absolute top-4 right-4 z-10 p-2 bg-[#FAF8F5]/90 border border-[#E5DFD5] text-[#181614] rounded-lg hover:bg-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Left Image */}
        <div className="bg-[#EFECE6] min-h-[320px] lg:min-h-[520px] relative overflow-hidden">
          {!imgError ? (
            <img
              src={product.image_url}
              alt={product.name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-linear-to-br from-[#EFECE6] to-[#E3DDD2]">
              <ShoppingBag className="w-10 h-10 text-[#9A7B4F] mb-3" />
              <p className="font-display text-xl text-[#181614]">{product.name}</p>
            </div>
          )}
        </div>

        {/* Right Purchase & Comments */}
        <div className="p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#6B655D] mb-2">
              <span className="uppercase tracking-[0.14em] text-[#9A7B4F] font-medium">
                {product.category}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {product.stock > 0 ? `${product.stock} en stock` : 'Rupture temporaire'}
              </span>
            </div>

            <h2 id="pdp-title" className="text-3xl font-display font-semibold text-[#181614] leading-tight">
              {product.name}
            </h2>

            <p className="mt-3 text-xl font-mono tabular-nums font-medium text-[#181614]">
              {formatPrice(product.price, product.currency)}
            </p>

            <p className="mt-4 text-sm leading-relaxed text-[#4A453E]">
              {product.description}
            </p>

            {product.admin_comment && (
              <div className="mt-5 p-4 rounded-lg bg-[#F3EFEA] border border-[#E5DFD5]">
                <p className="text-xs uppercase tracking-[0.12em] text-[#9A7B4F] font-medium mb-1">
                  Note de la Maison
                </p>
                <p className="text-sm text-[#2D2924] italic leading-relaxed">
                  « {product.admin_comment} »
                </p>
              </div>
            )}

            <div className="mt-6 flex items-center gap-3">
              <div className="flex items-center border border-[#DED7CB] rounded-lg bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="px-3 py-2.5 text-sm text-[#181614] hover:bg-[#F3EFEA] transition-colors"
                  aria-label="Diminuer la quantité"
                >
                  -
                </button>
                <span className="px-3 py-2.5 text-sm font-mono tabular-nums text-[#181614]">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, product.stock), q + 1))}
                  className="px-3 py-2.5 text-sm text-[#181614] hover:bg-[#F3EFEA] transition-colors"
                  aria-label="Augmenter la quantité"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={product.stock <= 0}
                onClick={() => {
                  onAddToCart(product, quantity);
                  onClose();
                }}
                className="flex-1 py-3 px-5 bg-[#181614] hover:bg-[#2C2824] disabled:opacity-40 text-[#FAF8F5] text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4" />
                {product.stock > 0 ? 'Ajouter au panier' : 'Indisponible'}
              </button>
            </div>
          </div>

          {/* Product Comments */}
          <div className="pt-5 border-t border-[#E5DFD5]">
            <div className="flex items-center gap-2 mb-3">
              <MessageSquare className="w-4 h-4 text-[#9A7B4F]" />
              <h3 className="text-sm font-semibold text-[#181614]">
                Commentaires clients ({comments.length})
              </h3>
            </div>

            <form onSubmit={handleCommentSubmit} className="space-y-2 mb-4">
              {!currentUser && (
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Votre prénom"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                />
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Partagez votre avis sur cet article..."
                  className="flex-1 px-3 py-2 text-xs bg-white border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-3.5 py-2 bg-[#9A7B4F] hover:bg-[#82663F] text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Publier
                </button>
              </div>
            </form>

            <div className="space-y-2.5 max-h-40 overflow-y-auto pr-1">
              {loadingComments ? (
                <p className="text-xs text-[#8C8479]">Chargement des avis...</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-[#8C8479]">
                  Aucun commentaire pour le moment. Soyez la première à donner votre avis.
                </p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-lg bg-white border border-[#EBE5DB]">
                    <div className="flex items-center justify-between text-xs text-[#6B655D] mb-1">
                      <span className="font-medium text-[#181614]">{c.author_name}</span>
                      <span className="font-mono text-[11px]">
                        {new Date(
                          c.created_at.includes('T') || c.created_at.endsWith('Z')
                            ? c.created_at
                            : `${c.created_at}Z`
                        ).toLocaleDateString('fr-FR')}
                      </span>
                    </div>
                    <p className="text-xs text-[#3E3932]">{c.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
