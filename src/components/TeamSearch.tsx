import { Search } from 'lucide-react';

type Props = { label: string; value: string; onChange: (value: string) => void };

export function TeamSearch({ label, value, onChange }: Props) {
    return (
        <label className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 text-slate-400">
            <Search size={15} aria-hidden="true" />
            <input type="search" aria-label={label} placeholder={label} value={value}
                onChange={event => onChange(event.target.value)}
                className="w-full min-w-0 rounded px-1 py-1 text-sm text-slate-800 placeholder:text-slate-500 focus-visible:outline-blue-600" />
        </label>
    );
}
