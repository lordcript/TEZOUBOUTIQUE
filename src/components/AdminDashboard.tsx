import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Package,
  MessageSquare,
  Users,
  Plus,
  Pencil,
  Trash2,
  Send,
  Upload,
  LogOut,
  ExternalLink,
  X,
  MessageCircle,
} from 'lucide-react';
import type {
  ActiveClient,
  AnalyticsData,
  AuthUser,
  ChatMessage,
  ChatThread,
  OrderRecord,
  Product,
  ProductComment,
  RegisteredClient,
} from '../types';
import { formatPrice } from './ProductDetailModal';

interface AdminDashboardProps {
  user: AuthUser;
  token: string;
  products: Product[];
  analytics: AnalyticsData | null;
  threads: ChatThread[];
  activeClients: ActiveClient[];
  registeredClients: RegisteredClient[];
  orders: OrderRecord[];
  wsConnected: boolean;
  onRefreshAll: () => void;
  onSelectThreadMessages: (threadId: string) => Promise<ChatMessage[]>;
  onSendReply: (threadId: string, content: string) => Promise<ChatMessage | null>;
  onIncomingThreadMessage: (cb: (msg: ChatMessage) => void) => () => void;
  onGoToStorefront: () => void;
  onLogout: () => void;
}

type AdminTab = 'overview' | 'products' | 'messages' | 'clients';
type PeriodKey = 'daily' | 'weekly' | 'monthly' | 'yearly';

const PRESET_GALLERY = [
  { label: 'Sacs Chrisbella', url: '/assets/aistudio/image_d91a8ac8.png' },
  { label: 'Escarpins Satin', url: '/src/assets/images/shoes_stiletto_editorial_1796167768688.jpg' },
  { label: 'Mocassins Cuir', url: '/src/assets/images/shoes_mocassin_collection_1796167770024.jpg' },
  { label: 'Sac & Foulard', url: '/src/assets/images/accessories_luxury_edit_1796167769186.jpg' },
  { label: 'Showroom Cabas', url: '/src/assets/images/hero_tezou_boutique_1796167767944.jpg' },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  token,
  products,
  analytics,
  threads,
  activeClients,
  registeredClients,
  orders,
  wsConnected,
  onRefreshAll,
  onSelectThreadMessages,
  onSendReply,
  onIncomingThreadMessage,
  onGoToStorefront,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [period, setPeriod] = useState<PeriodKey>('daily');

  // Product Form Modal
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pName, setPName] = useState('');
  const [pCategoryChoice, setPCategoryChoice] = useState('Sacs à main');
  const [pCustomCategory, setPCustomCategory] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pStock, setPStock] = useState('5');
  const [pDescription, setPDescription] = useState('');
  const [pAdminComment, setPAdminComment] = useState('');
  const [pImageUrl, setPImageUrl] = useState(PRESET_GALLERY[0].url);
  const [pFeatured, setPFeatured] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [productError, setProductError] = useState('');

  // Product Comments Inspection
  const [commentsModalProduct, setCommentsModalProduct] = useState<Product | null>(null);
  const [productComments, setProductComments] = useState<ProductComment[]>([]);

  // Real-time Messaging
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<ChatMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const unreadTotal = useMemo(
    () => threads.reduce((acc, t) => acc + (t.unread_admin || 0), 0),
    [threads]
  );

  const activeThreadIds = useMemo(
    () => new Set(activeClients.map((c) => c.threadId)),
    [activeClients]
  );

  useEffect(() => {
    const unsub = onIncomingThreadMessage((msg) => {
      if (msg.thread_id === selectedThreadId) {
        setThreadMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      }
    });
    return unsub;
  }, [selectedThreadId, onIncomingThreadMessage]);

  useEffect(() => {
    if (wsConnected || activeTab !== 'messages' || !selectedThreadId) return;
    const timer = setInterval(async () => {
      const msgs = await onSelectThreadMessages(selectedThreadId);
      setThreadMessages(msgs);
    }, 4000);
    return () => clearInterval(timer);
  }, [wsConnected, activeTab, selectedThreadId, onSelectThreadMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages.length]);

  const openThread = async (threadId: string) => {
    setSelectedThreadId(threadId);
    const msgs = await onSelectThreadMessages(threadId);
    setThreadMessages(msgs);
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadId || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const sent = await onSendReply(selectedThreadId, replyText.trim());
      if (sent) {
        setThreadMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
        setReplyText('');
      }
    } finally {
      setSendingReply(false);
    }
  };

  const openNewProductModal = () => {
    setEditingProduct(null);
    setPName('');
    setPCategoryChoice('Sacs à main');
    setPCustomCategory('');
    setPPrice('');
    setPStock('5');
    setPDescription('');
    setPAdminComment('');
    setPImageUrl(PRESET_GALLERY[0].url);
    setPFeatured(true);
    setProductError('');
    setShowProductForm(true);
  };

  const openEditProductModal = (p: Product) => {
    setEditingProduct(p);
    setPName(p.name);
    if (['Sacs à main', 'Chaussures', 'Accessoires', 'Prêt-à-porter'].includes(p.category)) {
      setPCategoryChoice(p.category);
      setPCustomCategory('');
    } else {
      setPCategoryChoice('Autre');
      setPCustomCategory(p.category);
    }
    setPPrice(String(p.price));
    setPStock(String(p.stock));
    setPDescription(p.description);
    setPAdminComment(p.admin_comment);
    setPImageUrl(p.image_url);
    setPFeatured(Boolean(p.featured));
    setProductError('');
    setShowProductForm(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setProductError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setProductError(data?.error || 'Erreur lors du téléversement.');
        return;
      }
      setPImageUrl(data.imageUrl);
    } catch {
      setProductError('Impossible de téléverser l’image.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setProductError('');
    const finalCategory = pCategoryChoice === 'Autre' ? pCustomCategory.trim() : pCategoryChoice;
    if (!finalCategory) {
      setProductError('Veuillez préciser le nom de la catégorie.');
      return;
    }

    setSavingProduct(true);
    try {
      const url = editingProduct ? `/api/products/${editingProduct.id}` : '/api/products';
      const method = editingProduct ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: pName.trim(),
          category: finalCategory,
          price: Number(pPrice),
          stock: Number(pStock),
          description: pDescription.trim(),
          admin_comment: pAdminComment.trim(),
          image_url: pImageUrl.trim(),
          featured: pFeatured,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProductError(data?.error || 'Erreur lors de l’enregistrement.');
        return;
      }
      setShowProductForm(false);
      onRefreshAll();
    } catch {
      setProductError('Erreur réseau.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (productId: number) => {
    await fetch(`/api/products/${productId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    onRefreshAll();
  };

  const openProductComments = async (p: Product) => {
    setCommentsModalProduct(p);
    const res = await fetch(`/api/products/${p.id}`);
    const data = await res.json();
    setProductComments(Array.isArray(data?.comments) ? data.comments : []);
  };

  const handleDeleteComment = async (commentId: number) => {
    await fetch(`/api/comments/${commentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    setProductComments((prev) => prev.filter((c) => c.id !== commentId));
    onRefreshAll();
  };

  const currentChartData = analytics ? analytics[period] : [];
  const maxVisits = Math.max(1, ...currentChartData.map((b) => b.visits));

  const tabLabels: Record<AdminTab, string> = {
    overview: 'Visiteurs & Statistiques',
    products: 'Catalogue d’articles',
    messages: 'Messagerie en temps réel',
    clients: 'Clients actifs sur le site',
  };

  return (
    <div className="min-h-screen bg-[#F5F4F1] text-[#181614] flex">
      {/* Sidebar */}
      <aside className="w-64 bg-[#12100E] text-[#FAF8F5] flex flex-col justify-between shrink-0 border-r border-[#26221E]">
        <div>
          <div className="px-6 py-5 border-b border-white/10">
            <span className="font-display text-2xl font-semibold tracking-tight text-white">
              TezoBoutique
            </span>
            <p className="text-xs text-[#A39B8E] mt-1 truncate">{user.email}</p>
          </div>

          <nav className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'overview'
                  ? 'bg-[#9A7B4F] text-white'
                  : 'text-[#C7BFA9] hover:bg-white/5 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              Visiteurs &amp; Stats
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'products'
                  ? 'bg-[#9A7B4F] text-white'
                  : 'text-[#C7BFA9] hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Package className="w-4 h-4 shrink-0" />
                Articles
              </span>
              <span className="text-xs font-mono tabular-nums opacity-80">{products.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'messages'
                  ? 'bg-[#9A7B4F] text-white'
                  : 'text-[#C7BFA9] hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <MessageSquare className="w-4 h-4 shrink-0" />
                Messagerie
              </span>
              {unreadTotal > 0 && (
                <span className="text-xs font-mono tabular-nums bg-white text-[#12100E] px-1.5 py-0.5 rounded">
                  {unreadTotal}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('clients')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'clients'
                  ? 'bg-[#9A7B4F] text-white'
                  : 'text-[#C7BFA9] hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Users className="w-4 h-4 shrink-0" />
                Clients actifs
              </span>
              <span className="text-xs font-mono tabular-nums opacity-80">
                {activeClients.length}
              </span>
            </button>
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-2">
          <div className="px-2 py-1 text-xs text-[#A39B8E] flex items-center gap-2">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                wsConnected ? 'bg-[#22C55E]' : 'bg-[#9A7B4F]'
              }`}
            />
            {wsConnected ? 'Temps réel actif' : 'Synchronisation active'}
          </div>
          <button
            type="button"
            onClick={onGoToStorefront}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#E5DFD5] hover:bg-white/10 rounded-lg transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            Voir la boutique client
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#FCA5A5] hover:bg-white/10 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-[#E5E2DC] px-8 flex items-center justify-between gap-8">
          <div className="text-sm text-[#6B655D]">
            <span>Administration</span>
            <span className="mx-2">/</span>
            <span className="font-semibold text-[#181614]">{tabLabels[activeTab]}</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openNewProductModal}
              className="px-4 py-2 bg-[#181614] hover:bg-[#2C2824] text-white text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Ajouter un article
            </button>
          </div>
        </header>

        <main className="flex-1 p-8 overflow-y-auto space-y-8">
          {/* TAB 1: VISITOR ANALYTICS */}
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white border border-[#E5E2DC] rounded-xl p-5">
                  <p className="text-xs text-[#6B655D] mb-1">Visiteurs aujourd’hui</p>
                  <p className="text-3xl font-mono tabular-nums font-semibold text-[#181614]">
                    {analytics?.summary.today ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E2DC] rounded-xl p-5">
                  <p className="text-xs text-[#6B655D] mb-1">Visiteurs cette semaine</p>
                  <p className="text-3xl font-mono tabular-nums font-semibold text-[#181614]">
                    {analytics?.summary.thisWeek ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E2DC] rounded-xl p-5">
                  <p className="text-xs text-[#6B655D] mb-1">Visiteurs ce mois</p>
                  <p className="text-3xl font-mono tabular-nums font-semibold text-[#181614]">
                    {analytics?.summary.thisMonth ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E2DC] rounded-xl p-5">
                  <p className="text-xs text-[#6B655D] mb-1">Visiteurs cette année</p>
                  <p className="text-3xl font-mono tabular-nums font-semibold text-[#181614]">
                    {analytics?.summary.thisYear ?? 0}
                  </p>
                </div>
              </div>

              {/* Visitor Breakdown Chart */}
              <div className="bg-white border border-[#E5E2DC] rounded-xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <h2 className="text-lg font-semibold text-[#181614]">
                      Fréquentation détaillée (base tezouB)
                    </h2>
                    <p className="text-xs text-[#6B655D]">
                      Suivi en temps réel par jour, semaine, mois et année ({analytics?.summary.total ?? 0} visites cumulées)
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#F3F1EC] rounded-lg w-fit">
                    {(
                      [
                        ['daily', 'Par jour'],
                        ['weekly', 'Par semaine'],
                        ['monthly', 'Par mois'],
                        ['yearly', 'Par année'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPeriod(key)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          period === key
                            ? 'bg-white text-[#181614] shadow-xs'
                            : 'text-[#6B655D] hover:text-[#181614]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {currentChartData.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#6B655D]">
                    Aucune visite enregistrée sur cette période.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {currentChartData.map((bucket) => {
                      const pct = Math.max(4, Math.round((bucket.visits / maxVisits) * 100));
                      return (
                        <div key={bucket.label} className="grid grid-cols-12 items-center gap-4 text-xs">
                          <span className="col-span-3 sm:col-span-2 font-mono tabular-nums text-[#4A453E]">
                            {bucket.label}
                          </span>
                          <div className="col-span-6 sm:col-span-8 h-6 bg-[#F5F4F1] rounded-md overflow-hidden">
                            <div
                              className="h-full bg-[#9A7B4F] rounded-md transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="col-span-3 sm:col-span-2 text-right font-mono tabular-nums text-[#181614]">
                            {bucket.visits} vis. ({bucket.uniqueVisitors} uniq.)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Orders */}
              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#181614]">
                    Commandes récentes ({orders.length})
                  </h2>
                </div>
                {orders.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#6B655D]">
                    Aucune commande passée pour le moment.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#FAF9F7] text-xs text-[#6B655D] border-b border-[#E5E2DC]">
                        <tr>
                          <th className="px-6 py-3 font-medium">Référence</th>
                          <th className="px-6 py-3 font-medium">Client</th>
                          <th className="px-6 py-3 font-medium">Téléphone</th>
                          <th className="px-6 py-3 font-medium">Adresse</th>
                          <th className="px-6 py-3 font-medium text-right">Montant</th>
                          <th className="px-6 py-3 font-medium">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE4]">
                        {orders.map((order) => (
                          <tr key={order.id} className="hover:bg-[#FAF9F7]">
                            <td className="px-6 py-3 font-mono tabular-nums font-medium">
                              {order.order_code}
                            </td>
                            <td className="px-6 py-3">{order.customer_name}</td>
                            <td className="px-6 py-3 font-mono tabular-nums text-xs">
                              {order.customer_phone}
                            </td>
                            <td className="px-6 py-3 text-xs text-[#6B655D] max-w-xs truncate">
                              {order.customer_address}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums font-medium">
                              {formatPrice(order.total_amount)}
                            </td>
                            <td className="px-6 py-3 text-xs text-[#16A34A] font-medium">
                              {order.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: PRODUCTS CRUD */}
          {activeTab === 'products' && (
            <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#181614]">
                    Gestion du catalogue (Chaussures, Sacs à main &amp; Autres)
                  </h2>
                  <p className="text-xs text-[#6B655D]">
                    Ajoutez, modifiez ou supprimez vos articles et consultez les commentaires clients.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewProductModal}
                  className="px-4 py-2 bg-[#9A7B4F] hover:bg-[#82663F] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Nouvel article
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#FAF9F7] text-xs text-[#6B655D] border-b border-[#E5E2DC]">
                    <tr>
                      <th className="px-6 py-3 font-medium">Article</th>
                      <th className="px-6 py-3 font-medium">Catégorie</th>
                      <th className="px-6 py-3 font-medium text-right">Prix</th>
                      <th className="px-6 py-3 font-medium text-right">Stock</th>
                      <th className="px-6 py-3 font-medium">Commentaire Boutique</th>
                      <th className="px-6 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FAF9F7]">
                        <td className="px-6 py-3">
                          <div className="flex items-center gap-3">
                            <img
                              src={p.image_url}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-lg object-cover bg-[#EFECE6] shrink-0"
                            />
                            <span className="font-medium text-[#181614]">{p.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-3 text-xs text-[#6B655D]">{p.category}</td>
                        <td className="px-6 py-3 text-right font-mono tabular-nums">
                          {formatPrice(p.price, p.currency)}
                        </td>
                        <td className="px-6 py-3 text-right font-mono tabular-nums">{p.stock}</td>
                        <td className="px-6 py-3 text-xs text-[#6B655D] max-w-xs truncate">
                          {p.admin_comment || '—'}
                        </td>
                        <td className="px-6 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openProductComments(p)}
                              title="Commentaires clients"
                              className="px-2.5 py-1.5 text-xs border border-[#E5E2DC] rounded-lg hover:bg-[#F3EFEA] inline-flex items-center gap-1 font-mono tabular-nums"
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-[#9A7B4F]" />
                              {p.comments_count ?? 0}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProductModal(p)}
                              aria-label="Modifier"
                              className="p-1.5 text-[#5A544C] hover:text-[#181614] border border-[#E5E2DC] rounded-lg"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p.id)}
                              aria-label="Supprimer"
                              className="p-1.5 text-[#8C8479] hover:text-[#DC2626] border border-[#E5E2DC] rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: REAL-TIME MESSAGING */}
          {activeTab === 'messages' && (
            <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[640px]">
              <div className="lg:col-span-4 border-r border-[#E5E2DC] flex flex-col">
                <div className="px-5 py-4 border-b border-[#E5E2DC]">
                  <h2 className="text-sm font-semibold text-[#181614]">
                    Messages visiteurs &amp; clients ({threads.length})
                  </h2>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[#F0ECE4]">
                  {threads.length === 0 ? (
                    <p className="p-6 text-xs text-[#6B655D] text-center">
                      Aucune conversation pour le moment.
                    </p>
                  ) : (
                    threads.map((t) => {
                      const isOnline = activeThreadIds.has(t.id);
                      const isSelected = selectedThreadId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => openThread(t.id)}
                          className={`w-full text-left px-5 py-3.5 transition-colors ${
                            isSelected ? 'bg-[#F5F2EC]' : 'hover:bg-[#FAF9F7]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-medium text-[#181614] flex items-center gap-2 truncate">
                              {isOnline && (
                                <span
                                  className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0"
                                  title="Connecté en direct"
                                />
                              )}
                              {t.participant_name}
                            </span>
                            {t.unread_admin > 0 && (
                              <span className="text-xs font-mono tabular-nums bg-[#9A7B4F] text-white px-1.5 py-0.5 rounded">
                                {t.unread_admin}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#6B655D] truncate">
                            {t.last_message || 'Nouvelle discussion'}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="lg:col-span-8 flex flex-col">
                {!selectedThreadId ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#6B655D]">
                    <MessageSquare className="w-10 h-10 text-[#B8AFA0] mb-3" />
                    <p className="text-sm font-medium text-[#181614]">
                      Sélectionnez une conversation
                    </p>
                    <p className="text-xs mt-1">
                      Répondez instantanément aux visiteurs et clients connectés sur TezoBoutique.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="px-6 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-[#181614]">
                          {threads.find((t) => t.id === selectedThreadId)?.participant_name ||
                            'Client en ligne'}
                        </h3>
                        <p className="text-xs text-[#6B655D]">
                          {activeThreadIds.has(selectedThreadId)
                            ? 'Connecté en direct sur le site'
                            : 'Hors ligne — recevra votre message à son retour'}
                        </p>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-3 bg-[#FAF9F7]">
                      {threadMessages.map((msg) => {
                        const isAdmin = msg.sender_role === 'admin';
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                          >
                            <span className="text-[11px] text-[#8C8479] mb-1 px-1">
                              {msg.sender_name} ·{' '}
                              {new Date(
                                msg.created_at.includes('T') || msg.created_at.endsWith('Z')
                                  ? msg.created_at
                                  : `${msg.created_at}Z`
                              ).toLocaleTimeString('fr-FR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <div
                              className={`max-w-[75%] px-4 py-2.5 rounded-xl text-sm ${
                                isAdmin
                                  ? 'bg-[#181614] text-white'
                                  : 'bg-white border border-[#E5E2DC] text-[#181614]'
                              }`}
                            >
                              {msg.content}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </div>

                    <form
                      onSubmit={handleReplySubmit}
                      className="p-4 border-t border-[#E5E2DC] bg-white flex gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Répondre au client en temps réel..."
                        className="flex-1 px-4 py-2.5 text-sm bg-[#FAF8F5] border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply}
                        className="px-5 py-2.5 bg-[#9A7B4F] hover:bg-[#82663F] text-white text-xs font-medium rounded-lg inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <Send className="w-4 h-4" />
                        Envoyer
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: ACTIVE CLIENTS */}
          {activeTab === 'clients' && (
            <div className="space-y-8">
              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-[#181614]">
                      Clients &amp; Visiteurs actifs en ce moment ({activeClients.length})
                    </h2>
                    <p className="text-xs text-[#6B655D]">
                      Mise à jour instantanée par WebSocket dès qu’un visiteur navigue sur TezoBoutique.
                    </p>
                  </div>
                </div>

                {activeClients.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#6B655D]">
                    Aucun autre visiteur connecté en ce moment.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#FAF9F7] text-xs text-[#6B655D] border-b border-[#E5E2DC]">
                        <tr>
                          <th className="px-6 py-3 font-medium">Client / Visiteur</th>
                          <th className="px-6 py-3 font-medium">Statut</th>
                          <th className="px-6 py-3 font-medium">Page consultée</th>
                          <th className="px-6 py-3 font-medium">Connecté depuis</th>
                          <th className="px-6 py-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE4]">
                        {activeClients.map((c) => (
                          <tr key={c.connectionId} className="hover:bg-[#FAF9F7]">
                            <td className="px-6 py-3 font-medium text-[#181614]">
                              {c.displayName}
                              {c.email && (
                                <span className="block text-xs text-[#6B655D] font-normal">
                                  {c.email}
                                </span>
                              )}
                            </td>
                            <td className="px-6 py-3 text-xs text-[#16A34A] font-medium">
                              {c.role === 'client' ? 'Client inscrit · En ligne' : 'Visiteur · En ligne'}
                            </td>
                            <td className="px-6 py-3 text-xs text-[#4A453E]">{c.currentPage}</td>
                            <td className="px-6 py-3 text-xs font-mono tabular-nums text-[#6B655D]">
                              {new Date(c.connectedAt).toLocaleTimeString('fr-FR')}
                            </td>
                            <td className="px-6 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('messages');
                                  openThread(c.threadId);
                                }}
                                className="px-3 py-1.5 text-xs font-medium bg-[#181614] text-white rounded-lg hover:bg-[#2C2824]"
                              >
                                Discuter
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E5E2DC]">
                  <h2 className="text-base font-semibold text-[#181614]">
                    Comptes clients enregistrés ({registeredClients.length})
                  </h2>
                </div>
                {registeredClients.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#6B655D]">
                    Aucun compte client inscrit pour l’instant.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#FAF9F7] text-xs text-[#6B655D] border-b border-[#E5E2DC]">
                        <tr>
                          <th className="px-6 py-3 font-medium">Nom</th>
                          <th className="px-6 py-3 font-medium">E-mail</th>
                          <th className="px-6 py-3 font-medium text-right">Messages</th>
                          <th className="px-6 py-3 font-medium text-right">Inscription</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE4]">
                        {registeredClients.map((rc) => (
                          <tr key={rc.id}>
                            <td className="px-6 py-3 font-medium">{rc.name}</td>
                            <td className="px-6 py-3 text-xs text-[#6B655D]">{rc.email}</td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums">
                              {rc.messages_count}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums text-xs text-[#6B655D]">
                              {new Date(
                                rc.created_at.includes('T') || rc.created_at.endsWith('Z')
                                  ? rc.created_at
                                  : `${rc.created_at}Z`
                              ).toLocaleDateString('fr-FR')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Product Add / Edit Modal */}
      {showProductForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#12100E]/60 p-4">
          <div className="w-full max-w-xl bg-white border border-[#E5E2DC] rounded-xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#E5E2DC] mb-5">
              <h3 className="text-xl font-display font-semibold text-[#181614]">
                {editingProduct ? 'Modifier l’article' : 'Ajouter un nouvel article'}
              </h3>
              <button
                type="button"
                onClick={() => setShowProductForm(false)}
                className="p-1.5 text-[#6B655D] hover:text-[#181614]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {productError && (
              <div className="mb-4 p-3 rounded-lg bg-[#DC2626]/10 text-xs text-[#991B1B]">
                {productError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#4A453E] mb-1">
                  Nom de l’article
                </label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Ex: Escarpins Velours Émeraude"
                  className="w-full px-3.5 py-2 text-sm border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4A453E] mb-1">
                    Catégorie
                  </label>
                  <select
                    value={pCategoryChoice}
                    onChange={(e) => setPCategoryChoice(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DED7CB] rounded-lg bg-white focus:outline-none focus:border-[#9A7B4F]"
                  >
                    <option value="Sacs à main">Sacs à main</option>
                    <option value="Chaussures">Chaussures</option>
                    <option value="Accessoires">Accessoires</option>
                    <option value="Prêt-à-porter">Prêt-à-porter</option>
                    <option value="Autre">Autre catégorie au choix...</option>
                  </select>
                </div>

                {pCategoryChoice === 'Autre' && (
                  <div>
                    <label className="block text-xs font-medium text-[#4A453E] mb-1">
                      Nom de la catégorie personnalisée
                    </label>
                    <input
                      type="text"
                      required
                      value={pCustomCategory}
                      onChange={(e) => setPCustomCategory(e.target.value)}
                      placeholder="Ex: Bijoux, Lunettes, Ceintures"
                      className="w-full px-3.5 py-2 text-sm border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#4A453E] mb-1">
                    Prix (FCFA)
                  </label>
                  <input
                    type="number"
                    required
                    min={100}
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    placeholder="45000"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4A453E] mb-1">
                    Quantité en stock
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={pStock}
                    onChange={(e) => setPStock(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4A453E] mb-1">
                  Description détaillée
                </label>
                <textarea
                  rows={2}
                  value={pDescription}
                  onChange={(e) => setPDescription(e.target.value)}
                  placeholder="Matières, finitions, dimensions..."
                  className="w-full px-3.5 py-2 text-sm border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4A453E] mb-1">
                  Commentaire de l’administratrice sur cet article
                </label>
                <textarea
                  rows={2}
                  value={pAdminComment}
                  onChange={(e) => setPAdminComment(e.target.value)}
                  placeholder="Conseil style, pointure ou note éditoriale visible par les clientes..."
                  className="w-full px-3.5 py-2 text-sm border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4A453E] mb-1.5">
                  Photographie de l’article
                </label>
                <div className="flex items-center gap-2 mb-2">
                  <input
                    type="text"
                    required
                    value={pImageUrl}
                    onChange={(e) => setPImageUrl(e.target.value)}
                    placeholder="/uploads/... ou https://..."
                    className="flex-1 px-3 py-2 text-xs font-mono border border-[#DED7CB] rounded-lg focus:outline-none focus:border-[#9A7B4F]"
                  />
                  <label className="px-3 py-2 bg-[#F3EFEA] hover:bg-[#E5DFD5] text-xs font-medium rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingImg ? 'Envoi...' : 'Importer'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_GALLERY.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setPImageUrl(preset.url)}
                      className={`px-2.5 py-1 text-[11px] rounded border transition-colors ${
                        pImageUrl === preset.url
                          ? 'bg-[#181614] text-white border-[#181614]'
                          : 'bg-[#FAF8F5] text-[#5A544C] border-[#E5DFD5]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#4A453E]">
                <input
                  type="checkbox"
                  checked={pFeatured}
                  onChange={(e) => setPFeatured(e.target.checked)}
                />
                Mettre cet article en avant dans la vitrine
              </label>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#E5E2DC]">
                <button
                  type="button"
                  onClick={() => setShowProductForm(false)}
                  className="px-4 py-2 text-xs font-medium text-[#5A544C] border border-[#DED7CB] rounded-lg"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-5 py-2 text-xs font-medium bg-[#181614] hover:bg-[#2C2824] text-white rounded-lg"
                >
                  {savingProduct ? 'Enregistrement...' : editingProduct ? 'Mettre à jour' : 'Publier l’article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Comments Moderation Modal */}
      {commentsModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#12100E]/60 p-4">
          <div className="w-full max-w-lg bg-white border border-[#E5E2DC] rounded-xl shadow-2xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E2DC] mb-4">
              <h3 className="text-lg font-semibold text-[#181614]">
                Commentaires — {commentsModalProduct.name}
              </h3>
              <button
                type="button"
                onClick={() => setCommentsModalProduct(null)}
                className="p-1.5 text-[#6B655D]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {productComments.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#6B655D]">
                Aucun commentaire client sur cet article.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {productComments.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E5E2DC] flex items-start justify-between gap-3"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#181614]">
                        {c.author_name}{' '}
                        <span className="font-normal text-[#6B655D]">
                          ·{' '}
                          {new Date(
                            c.created_at.includes('T') || c.created_at.endsWith('Z')
                              ? c.created_at
                              : `${c.created_at}Z`
                          ).toLocaleDateString('fr-FR')}
                        </span>
                      </p>
                      <p className="text-sm text-[#3E3932] mt-1">{c.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteComment(c.id)}
                      aria-label="Supprimer le commentaire"
                      className="text-[#8C8479] hover:text-[#DC2626] p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
