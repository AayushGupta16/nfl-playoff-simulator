import React, { useState } from 'react';
import { clsx } from 'clsx';

export const TeamIcon: React.FC<{ url?: string, name: string, className?: string, size?: 'sm' | 'md' | 'lg' | 'xl' }> = ({ url, name, className, size = 'md' }) => {
    const [error, setError] = useState(false);
    
    const sizeClasses = {
        sm: "w-6 h-6",
        md: "w-8 h-8",
        lg: "w-12 h-12",
        xl: "w-16 h-16"
    }[size];

    if (!url || error) {
        const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
        return (
             <div className={clsx("bg-slate-100 rounded-full flex items-center justify-center text-slate-500 font-bold text-xs border border-slate-200", sizeClasses, className)}>
                {initials}
            </div>
        );
    }

    return (
        <img 
            src={url} 
            alt={name} 
            className={clsx("object-contain", sizeClasses, className)}
            onError={() => setError(true)} 
        />
    );
};

