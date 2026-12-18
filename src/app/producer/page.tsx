'use client';

import React, { useState } from 'react';
import { Navbar } from '@/components/Navbar';
import { ProducerSection } from '@/components/ProducerSection';
import { CartDrawer } from '@/components/CartDrawer';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { Footer } from '@/components/Footer';
import { initialUser } from '@/lib/data';
import { CartItem, UserProfile } from '@/lib/types';
import { getStoredUserSession } from '@/lib/userSession';

export default function ProducerPage() {
  const [user, setUser] = useState<UserProfile>(initialUser);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);

  React.useEffect(() => {
    const session = getStoredUserSession();
    if (session.isLoggedIn && session.user) {
      setUser(session.user);
    }
    try {
      const saved = localStorage.getItem('mymbmart_cart');
      if (saved) setCartItems(JSON.parse(saved));
    } catch {}
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <Navbar
        user={user}
        cartCount={cartItems.reduce((acc, i) => acc + i.quantity, 0)}
        onOpenCart={() => setIsCartOpen(true)}
      />

      <main className="flex-1">
        <ProducerSection />
      </main>

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cartItems={cartItems}
        onUpdateQuantity={() => {}}
        onRemoveItem={() => {}}
        onClearCart={() => {}}
        walletBalance={0}
        onOrderSuccess={() => {}}
      />

      <MobileBottomNav
        cartCount={cartItems.reduce((acc, i) => acc + i.quantity, 0)}
        onOpenCart={() => setIsCartOpen(true)}
      />

      <Footer />
    </div>
  );
}
