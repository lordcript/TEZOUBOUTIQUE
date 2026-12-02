import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveClient,
  AnalyticsData,
  AuthUser,
  CartItem,
  ChatMessage,
  ChatThread,
  OrderRecord,
  Product,
  RegisteredClient,
} from './types';
import { Storefront } from './components/Storefront';
import { AdminDashboard } from './components/AdminDashboard';
import { UnifiedAuthModal } from './components/UnifiedAuthModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { CartDrawer } from './components/CartDrawer';
import { ClientChatDrawer } from './components/ClientChatDrawer';

export default function App() {
  const [visitorId] = useState<string>(() => crypto.randomUUID());
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [viewMode, setViewMode] = useState<'storefront' | 'admin'>('storefront');

  // Catalog state
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Tout');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);

  // Cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Modals & Drawers
  const [authOpen, setAuthOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  // Client chat messages
  const [clientMessages, setClientMessages] = useState<ChatMessage[]>([]);

  // Admin state
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeClients, setActiveClients] = useState<ActiveClient[]>([]);
  const [registeredClients, setRegisteredClients] = useState<RegisteredClient[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);

  // WebSocket state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const incomingAdminMsgListeners = useRef<Set<(msg: ChatMessage) => void>>(new Set());

  const fetchProducts = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedCategory && selectedCategory !== 'Tout') {
        params.set('category', selectedCategory);
      }
      if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      }
      const res = await fetch(`/api/products?${params.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setProducts(Array.isArray(data.products) ? data.products : []);
        if (Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      }
    } catch {
      // ignore transient error
    }
  }, [selectedCategory, searchQuery]);

  const fetchClientThread = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/messages/my-thread?visitorId=${encodeURIComponent(visitorId)}`, {
        headers,
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.messages)) {
        setClientMessages(data.messages);
      }
    } catch {
      // ignore
    }
  }, [token, visitorId]);

  const fetchAdminData = useCallback(async () => {
    if (!token || currentUser?.role !== 'admin') return;
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [anRes, thRes, clRes, ordRes] = await Promise.all([
        fetch('/api/admin/analytics', { headers }),
        fetch('/api/admin/threads', { headers }),
        fetch('/api/admin/clients', { headers }),
        fetch('/api/admin/orders', { headers }),
      ]);
      if (anRes.ok) setAnalytics(await anRes.json());
      if (thRes.ok) {
        const d = await thRes.json();
        setThreads(Array.isArray(d.threads) ? d.threads : []);
      }
      if (clRes.ok) {
        const d = await clRes.json();
        setActiveClients(Array.isArray(d.activeOnline) ? d.activeOnline : []);
        setRegisteredClients(Array.isArray(d.registeredClients) ? d.registeredClients : []);
      }
      if (ordRes.ok) {
        const d = await ordRes.json();
        setOrders(Array.isArray(d.orders) ? d.orders : []);
      }
    } catch {
      // ignore
    }
  }, [token, currentUser?.role]);

  // Log real visit on initial load
  useEffect(() => {
    fetch('/api/analytics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, path: '/' }),
    }).catch(() => {});
  }, [visitorId]);

  // Persistent session heartbeat in DB (works on both Vercel serverless and local)
  useEffect(() => {
    const sendHeartbeat = () => {
      if (currentUser?.role === 'admin') return;
      const pageLabel = activeProduct
        ? `Article : ${activeProduct.name}`
        : selectedCategory !== 'Tout'
          ? `Catégorie : ${selectedCategory}`
          : 'Boutique';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      fetch('/api/analytics/heartbeat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          visitorId,
          displayName: currentUser?.name || '',
          currentPage: pageLabel,
        }),
      }).catch(() => {});
    };

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 25000);
    return () => clearInterval(timer);
  }, [visitorId, token, currentUser, activeProduct, selectedCategory]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    fetchClientThread();
  }, [fetchClientThread]);

  useEffect(() => {
    if (currentUser?.role === 'admin' && viewMode === 'admin') {
      fetchAdminData();
    }
  }, [currentUser?.role, viewMode, fetchAdminData]);

  // Real-time WebSocket connection (with clean stop if unavailable on serverless like Vercel)
  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let failedAttempts = 0;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        failedAttempts = 0;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'hello',
            visitorId,
            token: token || '',
            displayName: currentUser?.name || '',
            currentPage: viewMode === 'admin' ? 'Console Admin' : 'Boutique',
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'visitor:update' && payload.analytics) {
            setAnalytics(payload.analytics);
          } else if (payload.type === 'presence:update' && Array.isArray(payload.activeClients)) {
            setActiveClients(payload.activeClients);
          } else if (payload.type === 'chat:threads' && Array.isArray(payload.threads)) {
            setThreads(payload.threads);
          } else if (payload.type === 'chat:message' && payload.message) {
            const msg: ChatMessage = payload.message;
            setClientMessages((prev) => {
              if (prev.some((m) => m.id === msg.id)) return prev;
              const expectedThread = currentUser ? `user-${currentUser.id}` : `visitor-${visitorId}`;
              if (msg.thread_id === expectedThread) {
                return [...prev, msg];
              }
              return prev;
            });
            for (const listener of incomingAdminMsgListeners.current) {
              listener(msg);
            }
          } else if (payload.type === 'order:created') {
            fetchAdminData();
            fetchProducts();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        failedAttempts += 1;
        if (!closed && failedAttempts < 3) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [visitorId, token, currentUser, viewMode, fetchAdminData, fetchProducts]);

  // Adaptive HTTP sync fallback when WebSockets are inactive (e.g., on Vercel serverless)
  useEffect(() => {
    if (wsConnected) return;
    if (!chatOpen && !(currentUser?.role === 'admin' && viewMode === 'admin')) return;

    const timer = setInterval(() => {
      if (chatOpen) {
        fetchClientThread();
      }
      if (currentUser?.role === 'admin' && viewMode === 'admin') {
        fetchAdminData();
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [wsConnected, chatOpen, currentUser?.role, viewMode, fetchClientThread, fetchAdminData]);

  // Update active page presence when browsing products or switching views
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const pageLabel = activeProduct
        ? `Article : ${activeProduct.name}`
        : viewMode === 'admin'
          ? 'Console Admin'
          : selectedCategory !== 'Tout'
            ? `Catégorie : ${selectedCategory}`
            : 'Boutique';
      ws.send(JSON.stringify({ type: 'page:change', currentPage: pageLabel }));
    }
  }, [activeProduct, viewMode, selectedCategory]);

  const handleAuthenticated = (newToken: string, user: AuthUser) => {
    setToken(newToken);
    setCurrentUser(user);
    setAuthOpen(false);
    if (user.role === 'admin') {
      setViewMode('admin');
    } else {
      setViewMode('storefront');
    }
  };

  const handleLogout = () => {
    setToken(null);
    setCurrentUser(null);
    setViewMode('storefront');
    setAnalytics(null);
    setThreads([]);
    setOrders([]);
  };

  const handleAddToCart = (product: Product, quantity = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(product.stock, item.quantity + quantity) }
            : item
        );
      }
      return [...prev, { product, quantity: Math.min(product.stock, quantity) }];
    });
    setCartOpen(true);
  };

  const handleUpdateCartQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: Math.min(item.product.stock, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveFromCart = (productId: number) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const handleSelectThreadMessages = useCallback(
    async (threadId: string): Promise<ChatMessage[]> => {
      if (!token) return [];
      const res = await fetch(`/api/admin/threads/${encodeURIComponent(threadId)}/messages`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      return Array.isArray(data?.messages) ? data.messages : [];
    },
    [token]
  );

  const handleSendAdminReply = useCallback(
    async (threadId: string, content: string): Promise<ChatMessage | null> => {
      if (!token) return null;
      const res = await fetch(`/api/admin/threads/${encodeURIComponent(threadId)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content }),
      });
      const data = await res.json();
      return data?.message || null;
    },
    [token]
  );

  const subscribeAdminMsg = useCallback((cb: (msg: ChatMessage) => void) => {
    incomingAdminMsgListeners.current.add(cb);
    return () => {
      incomingAdminMsgListeners.current.delete(cb);
    };
  }, []);

  if (viewMode === 'admin' && currentUser?.role === 'admin' && token) {
    return (
      <AdminDashboard
        user={currentUser}
        token={token}
        products={products}
        analytics={analytics}
        threads={threads}
        activeClients={activeClients}
        registeredClients={registeredClients}
        orders={orders}
        wsConnected={wsConnected}
        onRefreshAll={() => {
          fetchProducts();
          fetchAdminData();
        }}
        onSelectThreadMessages={handleSelectThreadMessages}
        onSendReply={handleSendAdminReply}
        onIncomingThreadMessage={subscribeAdminMsg}
        onGoToStorefront={() => setViewMode('storefront')}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <>
      <Storefront
        products={products}
        categories={categories}
        selectedCategory={selectedCategory}
        searchQuery={searchQuery}
        cartCount={cartCount}
        currentUser={currentUser}
        onSelectCategory={setSelectedCategory}
        onSearchChange={setSearchQuery}
        onOpenProduct={setActiveProduct}
        onQuickAdd={(p) => handleAddToCart(p, 1)}
        onOpenCart={() => setCartOpen(true)}
        onOpenChat={() => setChatOpen(true)}
        onOpenAuth={() => setAuthOpen(true)}
        onGoToAdmin={() => setViewMode('admin')}
        onLogout={handleLogout}
      />

      <UnifiedAuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <ProductDetailModal
        product={activeProduct}
        currentUser={currentUser}
        token={token}
        onClose={() => setActiveProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        isOpen={cartOpen}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onRemove={handleRemoveFromCart}
        onOrderSuccess={() => {
          setCart([]);
          fetchProducts();
        }}
      />

      <ClientChatDrawer
        isOpen={chatOpen}
        onClose={() => setChatOpen(false)}
        visitorId={visitorId}
        currentUser={currentUser}
        token={token}
        messages={clientMessages}
        wsConnected={wsConnected}
        onMessageSent={(msg) =>
          setClientMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
        }
      />
    </>
  );
}
