import React, { useState } from 'react';
import { Search, ShoppingBag, MessageCircle, ArrowRight } from 'lucide-react';
import type { AuthUser, Product } from '../types';
import { formatPrice } from './ProductDetailModal';

interface StorefrontProps {
  products: Product[];
  categories: string[];
  selectedCategory: string;
  searchQuery: string;
  cartCount: number;
  currentUser: AuthUser | null;
  onSelectCategory: (cat: string) => void;
  onSearchChange: (q: string) => void;
  onOpenProduct: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
  onOpenCart: () => void;
  onOpenChat: () => void;
  onOpenAuth: () => void;
  onGoToAdmin: () => void;
  onLogout: () => void;
}

const ProductCardImage: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-linear-to-br from-[#EFECE6] to-[#E3DDD2] p-6 text-center">
        <ShoppingBag className="w-8 h-8 text-[#9A7B4F] mb-2" />
        <span className="font-display text-lg text-[#181614]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
};

export const Storefront: React.FC<StorefrontProps> = ({
  products,
  categories,
  selectedCategory,
  searchQuery,
  cartCount,
  currentUser,
  onSelectCategory,
  onSearchChange,
  onOpenProduct,
  onQuickAdd,
  onOpenCart,
  onOpenChat,
  onOpenAuth,
  onGoToAdmin,
  onLogout,
}) => {
  const filterTabs = ['Tout', ...categories];

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#181614] flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 backdrop-blur-xs border-b border-[#E5DFD5]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-2xl font-display font-semibold tracking-tight text-[#181614] whitespace-nowrap shrink-0"
          >
            TezoBoutique
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5A544C]">
            <a
              href="#collection"
              onClick={() => onSelectCategory('Tout')}
              className="hover:text-[#181614] transition-colors whitespace-nowrap shrink-0"
            >
              Collection
            </a>
            <a
              href="#collection"
              onClick={() => onSelectCategory('Sacs à main')}
              className="hover:text-[#181614] transition-colors whitespace-nowrap shrink-0"
            >
              Sacs à main
            </a>
            <a
              href="#collection"
              onClick={() => onSelectCategory('Chaussures')}
              className="hover:text-[#181614] transition-colors whitespace-nowrap shrink-0"
            >
              Chaussures
            </a>
            <button
              type="button"
              onClick={onOpenChat}
              className="hover:text-[#181614] transition-colors whitespace-nowrap shrink-0"
            >
              Messagerie
            </button>
            <button
              type="button"
              onClick={onOpenCart}
              className="hover:text-[#181614] transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              Panier ({cartCount})
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {currentUser?.role === 'admin' ? (
              <button
                type="button"
                onClick={onGoToAdmin}
                className="px-4 py-2 text-xs font-medium text-[#FAF8F5] bg-[#181614] hover:bg-[#2C2824] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Tableau de bord
              </button>
            ) : currentUser ? (
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2 text-xs font-medium text-[#FAF8F5] bg-[#181614] hover:bg-[#2C2824] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Déconnexion
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-4 py-2 text-xs font-medium text-[#FAF8F5] bg-[#181614] hover:bg-[#2C2824] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Connexion
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Section 1: Hero Editorial */}
        <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center py-4">
              <p className="text-xs uppercase tracking-[0.2em] text-[#9A7B4F] font-medium mb-4">
                Maroquinerie &amp; Souliers d’Exception
              </p>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-display font-semibold text-[#181614] leading-[1.08] text-balance">
                L’allure intemporelle signée TezoBoutique.
              </h1>
              <p className="mt-5 text-base text-[#5A544C] leading-relaxed max-w-md">
                Sacs à main structurés, escarpins sculptés, mocassins en cuir italien et pièces de sélection curatées avec soin par notre maison.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href="#collection"
                  className="px-6 py-3 bg-[#181614] hover:bg-[#2C2824] text-[#FAF8F5] text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  Découvrir la collection
                  <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="px-5 py-3 border border-[#D4CBBF] hover:border-[#181614] text-[#181614] text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-4 h-4 text-[#9A7B4F]" />
                  Écrire à la boutique
                </button>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="w-full h-full min-h-[340px] lg:min-h-[480px] rounded-xl overflow-hidden border border-[#E5DFD5] bg-[#EFECE6]">
                <img
                  src="/src/assets/images/hero_tezou_boutique_1796167767944.jpg"
                  alt="Collection TezoBoutique sacs à main et chaussures sur travertin"
                  referrerPolicy="no-referrer"
                  className="w-full h-full lg:h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Collection & Filtres */}
        <section id="collection" className="max-w-7xl mx-auto px-6 py-12 border-t border-[#E5DFD5]">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-[#9A7B4F] font-medium mb-2">
                Catalogue Permanent
              </p>
              <h2 className="text-3xl sm:text-4xl font-display font-semibold text-[#181614]">
                Pièces sélectionnées
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8C8479] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Rechercher un article..."
                  className="pl-10 pr-4 py-2 text-sm bg-white border border-[#DED7CB] rounded-lg text-[#181614] placeholder:text-[#A39B8E] focus:outline-none focus:border-[#9A7B4F] w-full sm:w-64"
                />
              </div>
            </div>
          </div>

          {/* Interactive Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F0ECE4] rounded-lg w-fit mb-8">
            {filterTabs.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => onSelectCategory(cat)}
                className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === cat
                    ? 'bg-[#FAF8F5] text-[#181614] shadow-xs'
                    : 'text-[#6B655D] hover:text-[#181614]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {products.length === 0 ? (
            <div className="py-16 text-center border border-[#E5DFD5] rounded-xl bg-white">
              <p className="text-base font-medium text-[#181614]">
                Aucun article ne correspond à votre recherche.
              </p>
              <button
                type="button"
                onClick={() => {
                  onSelectCategory('Tout');
                  onSearchChange('');
                }}
                className="mt-4 px-4 py-2 text-xs font-medium bg-[#181614] text-white rounded-lg"
              >
                Réinitialiser les filtres
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
              {products.map((product) => (
                <article
                  key={product.id}
                  className="group bg-white border border-[#E5DFD5] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="aspect-4/3 w-full overflow-hidden bg-[#EFECE6] text-left focus-visible:outline-2 focus-visible:outline-[#9A7B4F]"
                  >
                    <ProductCardImage src={product.image_url} alt={product.name} />
                  </button>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[#6B655D] mb-1.5">
                        <span className="uppercase tracking-[0.12em] text-[#9A7B4F] font-medium">
                          {product.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.stock > 0 ? 'Disponible' : 'Épuisé'}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenProduct(product)}
                        className="text-left block w-full"
                      >
                        <h3 className="text-lg font-semibold text-[#181614] leading-snug group-hover:text-[#9A7B4F] transition-colors">
                          {product.name}
                        </h3>
                      </button>

                      {product.admin_comment && (
                        <p className="mt-2 text-xs text-[#6B655D] line-clamp-2 italic">
                          « {product.admin_comment} »
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#F0ECE4] flex items-center justify-between gap-3">
                      <span className="text-sm font-mono tabular-nums font-semibold text-[#181614]">
                        {formatPrice(product.price, product.currency)}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProduct(product)}
                          className="px-3 py-1.5 text-xs font-medium text-[#5A544C] hover:text-[#181614] border border-[#E5DFD5] rounded-lg transition-colors whitespace-nowrap"
                        >
                          Détails
                        </button>
                        <button
                          type="button"
                          disabled={product.stock <= 0}
                          onClick={() => onQuickAdd(product)}
                          className="px-3.5 py-1.5 text-xs font-medium bg-[#181614] hover:bg-[#2C2824] disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                        >
                          Ajouter
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Identité & Savoir-Faire TÉZOU_BOUTIQUE */}
        <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16 border-t border-[#E5DFD5]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-[#12100E] text-[#FAF8F5] rounded-xl overflow-hidden">
            <div className="lg:col-span-5 p-8 lg:p-12 flex flex-col justify-between gap-8">
              <div>
                <img
                  src="/assets/aistudio/image_13a2c013.png"
                  alt="Emblème officiel TÉZOU_BOUTIQUE"
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 object-cover rounded-xl border border-white/15 mb-6"
                />
                <h2 className="text-3xl sm:text-4xl font-display font-semibold text-white leading-tight text-balance">
                  Une maison dédiée aux détails justes.
                </h2>
                <p className="mt-4 text-sm text-[#D2CCC1] leading-relaxed">
                  Chaque sac à main et chaque paire de chaussures TezoBoutique est sélectionné pour l’équilibre de ses proportions, la noblesse de ses cuirs et sa tenue au quotidien. Besoin d’un conseil pointure ou d’une réservation privée ? Discutez en direct avec notre équipe.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="px-5 py-3 bg-[#9A7B4F] hover:bg-[#82663F] text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  Ouvrir la discussion en direct
                </button>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="px-5 py-3 border border-white/20 hover:border-white/50 text-[#FAF8F5] text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  Voir mon panier
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 min-h-[320px]">
              <img
                src="/assets/aistudio/image_d91a8ac8.png"
                alt="Collection de sacs à main Chrisbella chez TezoBoutique"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>
      </main>

      {/* Mobile quick actions bar (strictly compact <= 15% viewport height) */}
      <div className="md:hidden sticky bottom-0 z-20 bg-[#FAF8F5]/95 backdrop-blur-xs border-t border-[#E5DFD5] px-4 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onOpenChat}
          className="flex-1 py-2.5 px-3 border border-[#DED7CB] rounded-lg text-xs font-medium text-[#181614] flex items-center justify-center gap-1.5"
        >
          <MessageCircle className="w-4 h-4 text-[#9A7B4F]" />
          Messagerie
        </button>
        <button
          type="button"
          onClick={onOpenCart}
          className="flex-1 py-2.5 px-3 bg-[#181614] text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 tabular-nums"
        >
          <ShoppingBag className="w-4 h-4" />
          Panier ({cartCount})
        </button>
      </div>

      {/* Section 4: Footer sobre */}
      <footer className="border-t border-[#E5DFD5] bg-[#F3EFEA]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B655D]">
          <div className="flex items-center gap-3">
            <span className="font-display text-base font-semibold text-[#181614]">TezoBoutique</span>
            <span aria-hidden="true">·</span>
            <span>@TÉZOU_BOUTIQUE</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#collection" className="hover:text-[#181614] transition-colors">
              Catalogue
            </a>
            <button type="button" onClick={onOpenChat} className="hover:text-[#181614] transition-colors">
              Service client
            </button>
            <button type="button" onClick={onOpenAuth} className="hover:text-[#181614] transition-colors">
              Espace membre
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
