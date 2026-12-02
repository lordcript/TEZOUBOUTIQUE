export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'client';
}

export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
  currency: string;
  stock: number;
  description: string;
  admin_comment: string;
  image_url: string;
  featured: number;
  comments_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ProductComment {
  id: number;
  product_id: number;
  author_name: string;
  author_role: 'admin' | 'client' | 'visitor';
  content: string;
  created_at: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface ChatThread {
  id: string;
  participant_name: string;
  participant_email: string;
  user_id: number | null;
  is_registered: number;
  last_message_at: string;
  unread_admin: number;
  last_message?: string;
}

export interface ChatMessage {
  id: number;
  thread_id: string;
  sender_role: 'admin' | 'client' | 'visitor';
  sender_name: string;
  content: string;
  is_read: number;
  created_at: string;
}

export interface ActiveClient {
  connectionId: string;
  visitorId: string;
  threadId: string;
  displayName: string;
  email: string;
  role: 'admin' | 'client' | 'visitor';
  currentPage: string;
  connectedAt: string;
  lastActivity: string;
}

export interface RegisteredClient {
  id: number;
  name: string;
  email: string;
  created_at: string;
  messages_count: number;
}

export interface AnalyticsBucket {
  label: string;
  visits: number;
  uniqueVisitors: number;
}

export interface AnalyticsData {
  summary: {
    today: number;
    thisWeek: number;
    thisMonth: number;
    thisYear: number;
    total: number;
  };
  daily: AnalyticsBucket[];
  weekly: AnalyticsBucket[];
  monthly: AnalyticsBucket[];
  yearly: AnalyticsBucket[];
}

export interface OrderRecord {
  id: number;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  items_json: string;
  total_amount: number;
  status: string;
  created_at: string;
}
