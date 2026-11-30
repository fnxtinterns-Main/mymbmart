import type { UserProfile, WalletState, Transaction, ProductItem } from './types';

export const initialUser: UserProfile = {
  id: '',
  memberId: '',
  name: 'Guest User',
  phone: '',
  email: '',
  role: 'CONSUMER',
  isActive: true,
  level: 'Silver',
  referralCode: '',
  directReferralsCount: 0,
  totalTeamCount: 0,
};

export const initialWallet: WalletState = {
  balance: 0,
  totalSavings: 0,
  actualCashback: 0,
  walletCredits: 0,
  referralRewards: 0,
  lifetimeEarned: 0,
  pendingWithdrawals: 0,
};

export const initialTransactions: Transaction[] = [];

export const monthlySavings: Array<{ month: string; amount: number }> = [];

export const sampleProducts: ProductItem[] = [];
