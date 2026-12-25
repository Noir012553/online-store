'use strict';

const { randomUUID } = require('node:crypto');

/**
 * Quản lý job deploy-preview chạy nền trong tiến trình backend.
 * Mục đích: trả 202 ngay để không giữ kết nối dài qua Worker/tunnel
 * (nguyên nhân lỗi 502/timeout); frontend poll trạng thái cho tới khi xong.
 * Lưu trong bộ nhớ nên job sẽ mất nếu backend khởi động lại giữa chừng
 * — chấp nhận được vì thao tác deploy chỉ kéo dài vài giây tới vài chục giây.
 */
const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_JOBS = 100;
const jobs = new Map();

const pruneExpired = () => {
  const now = Date.now();
  for (const [jobId, job] of jobs) {
    if (now - job.updatedAt > JOB_TTL_MS) jobs.delete(jobId);
  }
};

const toPublicJob = (job) => ({
  jobId: job.jobId,
  status: job.status,
  result: job.result,
  error: job.error,
  createdAt: job.createdAt,
  updatedAt: job.updatedAt,
});

// Chạy executor nền và ghi lại kết quả/lỗi để frontend poll được.
const startJob = (executor) => {
  pruneExpired();
  if (jobs.size >= MAX_JOBS) {
    const oldest = [...jobs.values()].sort((left, right) => left.createdAt - right.createdAt)[0];
    if (oldest) jobs.delete(oldest.jobId);
  }

  const job = {
    jobId: randomUUID(),
    status: 'processing',
    result: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  jobs.set(job.jobId, job);

  Promise.resolve()
    .then(executor)
    .then((result) => {
      job.status = 'succeeded';
      job.result = result;
      job.updatedAt = Date.now();
    })
    .catch((error) => {
      job.status = 'failed';
      job.error = {
        code: typeof error?.errorCode === 'string' ? error.errorCode : (error?.message || 'SOURCE_CONTROL_REQUEST_FAILED'),
        statusCode: Number.isInteger(error?.statusCode) ? error.statusCode : 500,
        details: Array.isArray(error?.details) ? error.details : undefined,
      };
      job.updatedAt = Date.now();
    });

  return job.jobId;
};

const getJob = (jobId) => {
  const job = jobs.get(jobId);
  return job ? toPublicJob(job) : null;
};

module.exports = { startJob, getJob };
