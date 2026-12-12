import { useEffect, useRef, useState } from 'react';
import { loadSeasonData } from './seasonData';

export function useSeasonData() {
    const request = useRef<ReturnType<typeof loadSeasonData> | null>(null);
    const [season, setSeason] = useState<Awaited<ReturnType<typeof loadSeasonData>>>();
    const [error, setError] = useState('');
    useEffect(() => {
        let active = true;
        request.current ??= loadSeasonData();
        request.current.then(data => { if (active) setSeason(data); },
            reason => { if (active) setError(reason instanceof Error ? reason.message : 'Failed to load NFL data.'); });
        return () => { active = false; };
    }, []);
    return { season, error };
}
