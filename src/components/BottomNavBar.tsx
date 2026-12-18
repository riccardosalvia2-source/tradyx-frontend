// ============================================================================
// TRADYX MOBILE-FIRST BOTTOM NAVIGATION BAR (src/components/BottomNavBar.tsx)
// 7 Core Sections: HOME, TRADE, HISTORY, STATS, WALLET, COACH, ATLAS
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
        { id: 'home', label: 'HOME', icon: Home },
        { id: 'trade', label: 'TRADE', icon: TrendingUp },
        { id: 'history', label: 'HISTORY', icon: History },
        { id: 'stats', label: 'STATS', icon: BarChart2 },
        { id: 'wallet', label: 'WALLET', icon: Wallet },
        { id: 'coach', label: 'COACH', icon: BrainCircuit },
        { id: 'atlas', label: 'ATLAS', icon: Globe },
    ];

    return (
        <nav
            className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#141D2E]/92 backdrop-blur-xl border-t border-white/15 shadow-[0_-8px_28px_0_rgba(0,0,0,0.42)] pb-[env(safe-area-inset-bottom,16px)] h-16 flex justify-around items-center px-1"
            role="navigation"
            aria-label="Mobile Bottom Navigation"
        >
            <div className="w-full max-w-lg mx-auto flex justify-between items-center h-full">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    const isAtlas = item.id === 'atlas';
                    const activeColor = isAtlas ? 'text-[#FACC15]' : 'text-[#F59E0B]';
                    const activeBar = isAtlas
                        ? 'bg-[#FACC15] shadow-[0_0_10px_#FACC15]'
                        : 'bg-[#F59E0B] shadow-[0_0_10px_#F59E0B]';
                    const activePill = isAtlas
                        ? 'bg-[#FACC15]/15 text-[#FACC15]'
                        : 'bg-[#F59E0B]/15 text-[#F59E0B]';

                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                                setActiveTab(item.id);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className={`relative flex flex-col items-center justify-center flex-1 h-full py-1 transition-all duration-200 select-none cursor-pointer active:scale-95 group ${
                                isActive ? activeColor : 'text-slate-300 hover:text-white'
                            }`}
                            aria-selected={isActive}
                        >
                            {/* Glowing indicator pill on top of active item */}
                            {isActive && (
                                <span className={`absolute top-0 w-6 sm:w-8 h-[2.5px] rounded-full ${activeBar}`} />
                            )}

                            <div
                                className={`p-1 rounded-xl transition-all ${
                                    isActive
                                        ? activePill
                                        : 'text-slate-300 group-hover:text-white'
                                }`}
                            >
                                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                            </div>

                            <span
                                className={`text-[9px] sm:text-[10px] tracking-tight uppercase font-sans mt-0.5 leading-none ${
                                    isActive ? `font-black ${activeColor}` : 'font-medium text-slate-300'
                                }`}
                            >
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
