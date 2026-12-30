// ============================================================================
// TRADYX MOBILE-FIRST BOTTOM NAVIGATION BAR (src/components/BottomNavBar.tsx)
// 7 Core sections: Home, Trade, History, Stats, Wallet, Coach, Atlas
// Optimized for iPhone / Safari PWA with iOS Home Indicator Safe Area
// ============================================================================

import React from 'react';
import {
    Home,
    TrendingUp,
    History,
    BarChart2,
    Wallet,
    BrainCircuit,
    Globe
} from 'lucide-react';

export type AppTab = 'home' | 'trade' | 'history' | 'stats' | 'wallet' | 'coach' | 'atlas';

interface BottomNavBarProps {
    activeTab: AppTab;
    setActiveTab: (tab: AppTab) => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
    activeTab,
    setActiveTab
}) => {
    const navItems: { id: AppTab; label: string; icon: React.FC<{ className?: string }> }[] = [
        { id: 'home', label: 'Home', icon: Home },
        { id: 'trade', label: 'Trade', icon: TrendingUp },
        { id: 'history', label: 'History', icon: History },
        { id: 'stats', label: 'Stats', icon: BarChart2 },
        { id: 'wallet', label: 'Wallet', icon: Wallet },
        { id: 'coach', label: 'Coach', icon: BrainCircuit },
        { id: 'atlas', label: 'Atlas', icon: Globe },
    ];

    return (
        <nav
            className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-bg border-t border-line px-1 pb-[env(safe-area-inset-bottom,0px)]"
            aria-label="Sezioni"
        >
            <div className="w-full max-w-lg mx-auto flex items-stretch h-16">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                                setActiveTab(item.id);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className={`flex-1 min-w-0 rounded-lg flex flex-col items-center justify-center gap-1.5 select-none cursor-pointer transition-colors ${
                                isActive ? 'text-text' : 'text-muted hover:text-text'
                            }`}
                            aria-current={isActive ? 'page' : undefined}
                        >
                            <Icon className="w-5 h-5 stroke-[1.8]" />
                            <span className="text-[11px] font-medium leading-none">
                                {item.label}
                            </span>
                        </button>
                    );
                })}
            </div>
        </nav>
    );
};

export default BottomNavBar;
