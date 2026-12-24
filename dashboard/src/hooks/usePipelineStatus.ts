import { useQuery } from '@tanstack/react-query';
import { mockApi } from '../services';
import { usePipelineStore } from '../stores';
import { useRefreshInterval } from './useRefreshInterval';

export function usePipelineStatus() {
    const { setDags } = usePipelineStore();

    const refetchInterval = useRefreshInterval(5000);

    return useQuery({
        queryKey: ['pipelines'],
        queryFn: async () => {
            const dags = await mockApi.getDags();
            setDags(dags);
            return dags;
        },
        refetchInterval,
        staleTime: 3000,
    });
}

export function usePipelineRuns(dagId?: string) {
    const { setRuns } = usePipelineStore();

    const refetchInterval = useRefreshInterval(10000);

    return useQuery({
        queryKey: ['pipeline-runs', dagId],
        queryFn: async () => {
            const runs = await mockApi.getDagRuns(dagId);
            setRuns(runs);
            return runs;
        },
        refetchInterval,
        staleTime: 5000,
    });
}
