export interface StockTokenConfig {
  command: string;
  symbol: string;
  name: string;
  category: 'Tokenized Stock' | 'Pre-IPO Tracker';
  searchQuery: string;
  solanaMint?: string;
  evmChain?: 'bsc' | 'base' | 'ethereum';
  evmAddress?: string;
}

export const STOCK_TOKENS: Record<string, StockTokenConfig> = {
  nvda: {
    command: 'nvda',
    symbol: 'NVDA',
    name: 'NVIDIA (Tokenized RWA)',
    category: 'Tokenized Stock',
    searchQuery: 'NVDAx',
  },
  tsla: {
    command: 'tsla',
    symbol: 'TSLA',
    name: 'Tesla (Tokenized RWA)',
    category: 'Tokenized Stock',
    searchQuery: 'TSLAx',
  },
  aapl: {
    command: 'aapl',
    symbol: 'AAPL',
    name: 'Apple (Tokenized RWA)',
    category: 'Tokenized Stock',
    searchQuery: 'AAPLx',
  },
  googl: {
    command: 'googl',
    symbol: 'GOOGL',
    name: 'Google / Alphabet (Tokenized RWA)',
    category: 'Tokenized Stock',
    searchQuery: 'GOOGLx',
  },
  openai: {
    command: 'openai',
    symbol: 'OPENAI',
    name: 'OpenAI (Pre-IPO / Ecosystem Tracker)',
    category: 'Pre-IPO Tracker',
    searchQuery: 'OpenAI',
  },
  spacex: {
    command: 'spacex',
    symbol: 'SPACEX',
    name: 'SpaceX (Pre-IPO / Ecosystem Tracker)',
    category: 'Pre-IPO Tracker',
    searchQuery: 'SpaceX',
  },
};

export const EVM_CHAINS = {
  bsc: {
    id: 'bsc',
    chainIdHex: '0x38',
    name: 'BNB Chain',
    nativeSymbol: 'BNB',
    nativeAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    usdcAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  },
  base: {
    id: 'base',
    chainIdHex: '0x2105',
    name: 'Base',
    nativeSymbol: 'ETH',
    nativeAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    usdcAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  },
  ethereum: {
    id: 'ethereum',
    chainIdHex: '0x1',
    name: 'Ethereum',
    nativeSymbol: 'ETH',
    nativeAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    usdcAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  },
} as const;
