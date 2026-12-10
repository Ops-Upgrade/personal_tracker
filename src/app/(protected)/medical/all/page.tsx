"use client";

import { useCallback, useState } from "react";
import { ROUTES } from "@/routes/paths";
import type { MedicalRecord } from "@/types/medical";
import PageShell from "@/components/common/PageShell";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import GenericViewPage from "@/components/common/GenericViewPage";
import GenericDomainModal from "@/components/common/GenericDomainModal";
import { useMedicalActions } from "@/hooks/useMedicalActions";
import { usePagedList } from "@/hooks/usePagedList";
import {
  fetchMedicalRecordsPage,
  fetchMedicalRecordsByIds,
  fetchMedicalRecords,
} from "@/api/medical";
import { medicalRecordHaystack } from "@/lib/search/haystacks";
import { MEDICAL_FIELDS, MEDICAL_COLUMNS } from "@/components/medical/config";

export default function MedicalAllPage() {
  const {
    userId,
    nowYear,
    nowMonth,
    isLoading,
    error,
    refreshData,
    items: records,
    hasMore,
    loadingMore,
    loadMore,
  } = usePagedList<MedicalRecord>({ fetchPage: fetchMedicalRecordsPage });

  const [modalTarget, setModalTarget] = useState<MedicalRecord | null>(null);

  const closeModal = () => setModalTarget(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    await refreshData(userId);
  }, [userId, refreshData]);

  const { handleDelete } = useMedicalActions({ userId, refresh });

  return (
    <>
      <PageShell
        backHref={ROUTES.MEDICAL}
        title="All Medical Records"
        description="Browse all your medical records by year and month."
        error={error}
        onRetry={() => userId && refreshData(userId)}
      >
        {isLoading && <LoadingSpinner />}

        {!isLoading && (
          <GenericViewPage
            data={records}
            columns={MEDICAL_COLUMNS}
            getItemKey={(rec) => rec.id}
            cacheKeyPrefix="medical_all"
            defaultSort={{ column: "date", direction: "asc" }}
            supportedViews={["all"]}
            getDateKey={(rec) => rec.date}
            itemNamePlural="medical records"
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMore()}
            onRowClick={(rec) => setModalTarget(rec)}
            onBulkDelete={async (ids, clearFn) => {
              for (const id of ids) await handleDelete(id);
              clearFn();
            }}
            nowYear={nowYear ?? undefined}
            nowMonth={nowMonth ?? undefined}
            userId={userId}
            search={{
              table: "records",
              getHaystack: medicalRecordHaystack,
              // Paged mode: search runs against the persistent index so it
              // reaches records beyond the loaded pages (D2-3).
              fetchByIds: (ids) =>
                userId ? fetchMedicalRecordsByIds(userId, ids) : Promise.resolve([]),
              fetchAll: () =>
                userId ? fetchMedicalRecords(userId) : Promise.resolve([]),
              placeholder: "Search all medical records…",
            }}
          />
        )}
      </PageShell>

      {modalTarget && userId && (
        <GenericDomainModal
          mode="record"
          domain="medical"
          target={{
            type: "record",
            id: modalTarget.id,
            data: modalTarget as unknown as Record<string, unknown>,
          }}
          fields={MEDICAL_FIELDS}
          userId={userId}
          onClose={closeModal}
          onSaved={async () => {
            await refresh();
          }}
          onDeleted={async () => {
            await refresh();
          }}
        />
      )}
    </>
  );
}
