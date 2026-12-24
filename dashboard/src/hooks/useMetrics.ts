import { useQuery } from '@tanstack/react-query';
import { mockApi } from '../services';
import { useMetricsStore } from '../stores';
import { useRefreshInterval } from './useRefreshInterval';

export function useDataQualityMetrics() {
    const { setQualityMetrics } = useMetricsStore();

    return useQuery({
        queryKey: ['quality-metrics'],
        queryFn: async () => {
            const metrics = await mockApi.getQualityMetrics();
            setQualityMetrics(metrics);
            return metrics;
        },
        staleTime: 30000,
    });
}

export function useRecordCounts() {
    const { setRecordCounts } = useMetricsStore();

    const refetchInterval = useRefreshInterval(15000);

    return useQuery({
        queryKey: ['record-counts'],
        queryFn: async () => {
            const counts = await mockApi.getRecordCounts();
            setRecordCounts(counts);
            return counts;
        },
        refetchInterval,
        staleTime: 10000,
    });
}

export function usePipelineMetrics() {
    const { setPipelineMetrics } = useMetricsStore();

    const refetchInterval = useRefreshInterval(10000);

    return useQuery({
        queryKey: ['pipeline-metrics'],
        queryFn: async () => {
            const metrics = await mockApi.getPipelineMetrics();
            setPipelineMetrics(metrics);
            return metrics;
        },
        refetchInterval,
        staleTime: 5000,
    });
}
