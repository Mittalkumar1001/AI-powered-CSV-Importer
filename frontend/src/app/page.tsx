'use client';

import React, { useState, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import { 
  Upload, 
  FileSpreadsheet, 
  Play, 
  Download, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  HelpCircle,
  Sun,
  Moon,
  Trash2,
  ListRestart
} from 'lucide-react';
import styles from './page.module.css';

interface RawRecord {
  [key: string]: string;
}

interface ProcessedRecord {
  name: string;
  email: string;
  mobile: string;
  crm_status: 'GOOD_LEAD_FOLLOW_UP' | 'DID_NOT_CONNECT' | 'BAD_LEAD' | 'SALE_DONE';
  data_source: 'leads_on_demand' | 'meridian_tower' | 'eden_park' | 'varah_swamy' | 'sarjapur_plots' | '';
  created_at: string;
  crm_note: string;
}

interface Batch {
  id: number;
  records: RawRecord[];
  status: 'pending' | 'processing' | 'completed' | 'failed';
  error?: string;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || '/api';

export default function Home() {
  // Theme state
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // File states
  const [file, setFile] = useState<File | null>(null);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<RawRecord[]>([]);
  
  // Mapping state
  const [mapping, setMapping] = useState<Record<string, string>>({
    name: '',
    email: '',
    mobile: '',
    crm_status: '',
    data_source: '',
    created_at: '',
    crm_note: ''
  });
  const [isMappingAutoDetecting, setIsMappingAutoDetecting] = useState(false);

  // Processing Queue states
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchSize, setBatchSize] = useState<number>(10);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processedRecords, setProcessedRecords] = useState<ProcessedRecord[]>([]);
  const [totalSkipped, setTotalSkipped] = useState<number>(0);
  const [generalError, setGeneralError] = useState<string | null>(null);

  // Virtualized table states
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(400);
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const ROW_HEIGHT = 48; // px

  // Theme effect
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Adjust virtualization container height on resize
  useEffect(() => {
    if (tableContainerRef.current) {
      setContainerHeight(tableContainerRef.current.clientHeight || 400);
    }
    const handleResize = () => {
      if (tableContainerRef.current) {
        setContainerHeight(tableContainerRef.current.clientHeight || 400);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [processedRecords]);

  // Toggle Theme
  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  // Drag and Drop handlers
  const [isDragActive, setIsDragActive] = useState(false);
  
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setIsDragActive(true);
    } else if (e.type === 'dragleave') {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.name.endsWith('.csv')) {
        handleFileSelect(droppedFile);
      } else {
        setGeneralError('Please upload a valid CSV file.');
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0]);
    }
  };

  // Parse CSV
  const handleFileSelect = (selectedFile: File) => {
    setFile(selectedFile);
    setGeneralError(null);
    setProcessedRecords([]);
    setTotalSkipped(0);
    setBatches([]);
    
    Papa.parse<RawRecord>(selectedFile, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        if (results.errors.length > 0 && results.data.length === 0) {
          setGeneralError(`Failed to parse CSV: ${results.errors[0].message}`);
          return;
        }
        
        const headers = results.meta.fields || [];
        setRawHeaders(headers);
        setRawRecords(results.data);
        
        // Auto-guess initial mappings
        guessMappings(headers);
      },
      error: (error) => {
        setGeneralError(`CSV Parsing Error: ${error.message}`);
      }
    });
  };

  // Guess columns based on keywords
  const guessMappings = (headers: string[]) => {
    const newMapping = { ...mapping };
    const lowerHeaders = headers.map(h => h.toLowerCase());

    const findMatch = (keywords: string[]) => {
      for (const keyword of keywords) {
        const idx = lowerHeaders.findIndex(h => h.includes(keyword));
        if (idx !== -1) return headers[idx];
      }
      return '';
    };

    newMapping.name = findMatch(['fullname', 'full name', 'lead name', 'name', 'client', 'customer']);
    newMapping.email = findMatch(['email', 'mail', 'email address', 'email_address']);
    newMapping.mobile = findMatch(['phone', 'mobile', 'contact', 'number', 'tel']);
    newMapping.crm_status = findMatch(['status', 'stage', 'progress', 'lead_status']);
    newMapping.data_source = findMatch(['source', 'medium', 'lead source', 'channel', 'data_source']);
    newMapping.created_at = findMatch(['date', 'created', 'time', 'created_at', 'added']);
    newMapping.crm_note = findMatch(['note', 'remark', 'comment', 'desc', 'description']);

    setMapping(newMapping);
  };

  // Call Gemini API to recommend mappings based on headers and sample records
  const autoMapWithAI = async () => {
    if (rawHeaders.length === 0) return;
    setIsMappingAutoDetecting(true);
    setGeneralError(null);

    const sampleRows = rawRecords.slice(0, 3);

    try {
      // In a real application we would call an endpoint on our backend.
      // Let's implement /api/auto-map on our backend which uses LLM to map columns
      const res = await fetch(`${BACKEND_URL}/auto-map`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          headers: rawHeaders,
          samples: sampleRows
        })
      });

      if (!res.ok) {
        throw new Error(`Auto-mapping request failed: ${res.statusText}`);
      }

      const data = await res.json();
      if (data.mapping) {
        setMapping({
          name: data.mapping.name || '',
          email: data.mapping.email || '',
          mobile: data.mapping.mobile || '',
          crm_status: data.mapping.crm_status || '',
          data_source: data.mapping.data_source || '',
          created_at: data.mapping.created_at || '',
          crm_note: data.mapping.crm_note || ''
        });
      }
    } catch (err: any) {
      console.error(err);
      // Fallback: trigger standard local heuristic
      guessMappings(rawHeaders);
      setGeneralError(`AI Mapping failed: ${err.message || err}. Used heuristic auto-mapping instead.`);
    } finally {
      setIsMappingAutoDetecting(false);
    }
  };

  // Reset page state
  const handleReset = () => {
    setFile(null);
    setRawHeaders([]);
    setRawRecords([]);
    setMapping({
      name: '',
      email: '',
      mobile: '',
      crm_status: '',
      data_source: '',
      created_at: '',
      crm_note: ''
    });
    setBatches([]);
    setProcessedRecords([]);
    setTotalSkipped(0);
    setGeneralError(null);
    setIsProcessing(false);
  };

  // Handle dropdown value change
  const handleMappingChange = (field: string, val: string) => {
    setMapping(prev => ({
      ...prev,
      [field]: val
    }));
  };

  // Start batch parsing and trigger AI normalizer
  const startProcessing = () => {
    if (rawRecords.length === 0) return;
    setGeneralError(null);
    setIsProcessing(true);
    setProcessedRecords([]);
    setTotalSkipped(0);

    // Split records into batches
    const chunked: Batch[] = [];
    let batchId = 1;
    for (let i = 0; i < rawRecords.length; i += batchSize) {
      chunked.push({
        id: batchId++,
        records: rawRecords.slice(i, i + batchSize),
        status: 'pending'
      });
    }

    setBatches(chunked);
    processQueue(chunked);
  };

  // Core processing queue loop with active concurrency management
  const processQueue = async (currentBatches: Batch[]) => {
    const queue = [...currentBatches];
    let activeWorkers = 0;
    const maxConcurrency = 2; // Process 2 batches in parallel to be fast but respect Gemini limits
    
    const runWorker = async () => {
      while (queue.length > 0) {
        const batchIndex = queue.findIndex(b => b.status === 'pending');
        if (batchIndex === -1) break;

        const batch = queue[batchIndex];
        batch.status = 'processing';
        setBatches([...queue]);

        let success = false;
        let retries = 0;
        const maxFrontendRetries = 2;

        while (retries <= maxFrontendRetries && !success) {
          if (retries > 0) {
            batch.status = 'processing';
            batch.error = `Retrying batch (${retries}/${maxFrontendRetries})...`;
            setBatches([...queue]);
            // wait 5 seconds before retrying
            await new Promise(resolve => setTimeout(resolve, 5000));
          }

          try {
            const res = await fetch(`${BACKEND_URL}/process-batch`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                records: batch.records,
                mapping: mapping
              })
            });

            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              throw new Error(errBody.details || errBody.error || `HTTP error ${res.status}`);
            }

            const result = await res.json();
            batch.status = 'completed';
            batch.error = undefined;
            success = true;
            
            setProcessedRecords(prev => [...prev, ...result.processed]);
            setTotalSkipped(prev => prev + (result.skippedCount || 0));
          } catch (err: any) {
            retries++;
            console.error(`Error processing batch ${batch.id} (Attempt ${retries}/${maxFrontendRetries}):`, err);
            batch.status = 'failed';
            batch.error = err.message || 'Unknown network error';
            
            if (retries > maxFrontendRetries) {
              break;
            }
          }
        }

        setBatches([...queue]);
      }
    };

    const workers = [];
    for (let i = 0; i < Math.min(maxConcurrency, queue.length); i++) {
      workers.push(runWorker());
    }

    await Promise.all(workers);
    setIsProcessing(false);
  };

  // Retry a failed batch
  const retryBatch = async (batchId: number) => {
    const queue = [...batches];
    const batch = queue.find(b => b.id === batchId);
    if (!batch) return;

    batch.status = 'pending';
    batch.error = undefined;
    setBatches(queue);

    // If queue process is not currently running, trigger it
    if (!isProcessing) {
      setIsProcessing(true);
      processQueue(queue);
    }
  };

  // Retry all failed batches
  const retryAllFailed = () => {
    const queue = batches.map(b => {
      if (b.status === 'failed') {
        return { ...b, status: 'pending' as const, error: undefined };
      }
      return b;
    });

    setBatches(queue);
    
    if (!isProcessing) {
      setIsProcessing(true);
      processQueue(queue);
    }
  };

  // Download processed leads as CSV
  const downloadCSV = () => {
    if (processedRecords.length === 0) return;

    // Papa.unparse automatically handles escaping, quotes and separators!
    const csvContent = Papa.unparse(processedRecords, {
      quotes: true, // Force quotes around all cell values for safe CSV rows
      newline: '\r\n'
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `cleaned_leads_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Calculate batch metrics
  const completedBatches = batches.filter(b => b.status === 'completed').length;
  const failedBatches = batches.filter(b => b.status === 'failed').length;
  const totalBatches = batches.length;
  const progressPercent = totalBatches > 0 ? Math.round((completedBatches / totalBatches) * 100) : 0;

  // Custom Table Virtualization Calculations
  const totalRows = processedRecords.length;
  const totalHeight = totalRows * ROW_HEIGHT;
  
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  };

  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 5);
  const endIndex = Math.min(totalRows, Math.floor((scrollTop + containerHeight) / ROW_HEIGHT) + 5);

  const visibleRows = processedRecords.slice(startIndex, endIndex);
  const topSpacerHeight = startIndex * ROW_HEIGHT;
  const bottomSpacerHeight = Math.max(0, totalHeight - (endIndex * ROW_HEIGHT));

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.titleArea}>
          <h1>CRM Lead AI Processor</h1>
          <p>Clean, map, and standardize messy spreadsheets into CRM-ready formats using Gemini AI</p>
        </div>
        <div className={styles.actions}>
          <button 
            onClick={toggleTheme} 
            className={styles.themeToggle} 
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {generalError && (
        <div className={`${styles.alert} ${styles.alertError} animate-fade-in`}>
          <AlertCircle size={18} />
          <div>{generalError}</div>
        </div>
      )}

      <main className={styles.mainGrid}>
        {/* Left Hand: Controls Panel */}
        <section className={styles.sidebar}>
          
          {/* Card 1: Import */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2>
                <Upload size={18} />
                Import Dataset
              </h2>
              {file && (
                <button onClick={handleReset} className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`} title="Remove File">
                  <Trash2 size={14} />
                  Clear
                </button>
              )}
            </div>

            {!file ? (
              <div 
                className={`${styles.dropzone} ${isDragActive ? styles.dropzoneActive : ''}`}
                onDragEnter={handleDrag}
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                onClick={() => document.getElementById('csvFileInput')?.click()}
              >
                <input 
                  type="file" 
                  id="csvFileInput" 
                  accept=".csv" 
                  style={{ display: 'none' }} 
                  onChange={handleFileInputChange}
                />
                <div className={styles.dropzoneIcon}>
                  <FileSpreadsheet size={40} />
                </div>
                <div className={styles.dropzoneText}>
                  <h3>Drag & Drop CSV file</h3>
                  <p>or click to browse from explorer</p>
                </div>
              </div>
            ) : (
              <div className={styles.fileMeta}>
                <FileSpreadsheet className={styles.dropzoneIcon} size={24} />
                <div className={styles.fileMetaText}>
                  <span className={styles.fileMetaName}>{file.name}</span>
                  <span className={styles.fileMetaSize}>{(file.size / 1024).toFixed(1)} KB | {rawRecords.length} records</span>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Mapping Configuration */}
          {file && (
            <div className={`${styles.card} animate-fade-in`}>
              <div className={styles.cardHeader}>
                <h2>
                  <HelpCircle size={18} />
                  Column Mapping
                </h2>
                <button 
                  onClick={autoMapWithAI} 
                  disabled={isMappingAutoDetecting || isProcessing}
                  className={`${styles.btn} ${styles.btnOutline} ${styles.btnSmall}`}
                >
                  <RefreshCw size={14} className={isMappingAutoDetecting ? styles['animate-spin'] : ''} />
                  {isMappingAutoDetecting ? 'Mapping...' : 'AI Auto-Map'}
                </button>
              </div>

              <div className={styles.mappingList}>
                {Object.keys(mapping).map((field) => {
                  const label = field.replace('_', ' ').toUpperCase();
                  return (
                    <div key={field} className={styles.mappingRow}>
                      <label>{label}</label>
                      <select 
                        value={mapping[field]} 
                        onChange={(e) => handleMappingChange(field, e.target.value)}
                        disabled={isProcessing}
                      >
                        <option value="">-- Leave Blank / None --</option>
                        {rawHeaders.map((header) => (
                          <option key={header} value={header}>{header}</option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div className={styles.mappingRow}>
                <label>BATCH SIZE (AI REQUESTS)</label>
                <select 
                  value={batchSize} 
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                  disabled={isProcessing}
                >
                  <option value="10">10 records per batch</option>
                  <option value="20">20 records per batch</option>
                  <option value="50">50 records per batch</option>
                  <option value="100">100 records per batch</option>
                </select>
              </div>

              <button 
                onClick={startProcessing} 
                disabled={isProcessing}
                className={`${styles.btn} ${styles.btnPrimary}`}
              >
                <Play size={16} />
                Process Dataset
              </button>
            </div>
          )}
        </section>

        {/* Right Hand: Output Panel */}
        <section className={styles.contentPanel}>
          {/* Card: Raw CSV Preview (only shown after upload, before processing starts) */}
          {rawRecords.length > 0 && batches.length === 0 && (
            <div className={`${styles.card} animate-fade-in`}>
              <div className={styles.cardHeader}>
                <h2>
                  <FileSpreadsheet size={18} />
                  Raw CSV Preview
                </h2>
                <span className={styles.fileMetaSize}>{rawRecords.length} records parsed</span>
              </div>

              <div className={styles.previewContainer}>
                <table className={styles.previewTable}>
                  <thead>
                    <tr>
                      {rawHeaders.map((header) => (
                        <th key={header}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rawRecords.slice(0, 15).map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {rawHeaders.map((header) => (
                          <td key={header} title={row[header] || ''}>
                            {row[header] !== undefined && row[header] !== null && String(row[header]).trim() !== '' ? (
                              String(row[header])
                            ) : (
                              <em style={{ color: 'var(--text-muted)' }}>null</em>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Showing first 15 rows. Scroll horizontally/vertically to view all columns. Configure mapping on the left, then click &quot;Process Dataset&quot; to begin AI cleaning.
              </p>
            </div>
          )}

          {/* Card: Processing Queue Status */}
          {batches.length > 0 && (
            <div className={`${styles.card} animate-fade-in`}>
              <div className={styles.cardHeader}>
                <h2>AI Processing Progress</h2>
                {failedBatches > 0 && (
                  <button 
                    onClick={retryAllFailed} 
                    disabled={isProcessing}
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSmall}`}
                  >
                    <ListRestart size={14} />
                    Retry All Failed
                  </button>
                )}
              </div>

              <div className={styles.progressContainer}>
                <div className={styles.progressBarTrack}>
                  <div className={styles.progressBarFill} style={{ width: `${progressPercent}%` }} />
                </div>
                <div className={styles.progressText}>
                  <span>Progress: {completedBatches} / {totalBatches} batches ({progressPercent}%)</span>
                  {isProcessing && <span className={styles['animate-pulse']}>Processing batches...</span>}
                </div>
              </div>

              <div className={styles.statsGrid}>
                <div className={styles.statItem}>
                  <span className={styles.statLabel}>RAW TOTAL</span>
                  <span className={styles.statValue}>{rawRecords.length}</span>
                </div>
                <div className={styles.statItem}>
                  <span className={styles.statLabel}>CLEAN LEADS</span>
                  <span className={`${styles.statValue} ${styles.statValueSuccess}`}>{processedRecords.length}</span>
                </div>
                <div className={styles.statItem}>
                  <span className={styles.statLabel}>SKIPPED LEADS</span>
                  <span className={`${styles.statValue} ${styles.statValueWarning}`}>{totalSkipped}</span>
                </div>
                <div className={styles.statItem}>
                  <span className={styles.statLabel}>FAILED BATCHES</span>
                  <span className={`${styles.statValue} ${failedBatches > 0 ? styles.statValueError : ''}`}>{failedBatches}</span>
                </div>
              </div>

              {/* Batches detailed queue list */}
              <div className={styles.batchList}>
                {batches.map((batch) => (
                  <div key={batch.id} className={styles.batchItem}>
                    <div className={styles.batchInfo}>
                      <span className={styles.batchName}>Batch #{batch.id}</span>
                      <span className={styles.batchDetails}>Contains {batch.records.length} records</span>
                      {batch.error && (
                        <span className={batch.status === 'failed' ? styles.batchStatusFailed : styles.batchStatusWarning}>
                          {batch.status === 'failed' ? 'Error: ' : ''}{batch.error}
                        </span>
                      )}
                    </div>
                    <div className={styles.batchState}>
                      {batch.status === 'pending' && <span className={styles.batchStatusPending}>Pending</span>}
                      {batch.status === 'processing' && (
                        <span className={styles.batchStatusProcessing}>
                          <RefreshCw size={14} className={styles['animate-spin']} />
                          AI Processing
                        </span>
                      )}
                      {batch.status === 'completed' && (
                        <span className={styles.batchStatusCompleted}>
                          <CheckCircle2 size={16} />
                          Completed
                        </span>
                      )}
                      {batch.status === 'failed' && (
                        <>
                          <button 
                            onClick={() => retryBatch(batch.id)} 
                            disabled={isProcessing}
                            className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
                          >
                            <RefreshCw size={12} />
                            Retry
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Card: virtualized preview table of clean leads */}
          <div className={styles.card} style={{ flexGrow: 1 }}>
            <div className={styles.cardHeader}>
              <h2>
                <CheckCircle2 size={18} style={{ color: processedRecords.length > 0 ? 'var(--success)' : 'inherit' }} />
                Clean Leads Table
              </h2>
              {processedRecords.length > 0 && (
                <button onClick={downloadCSV} className={`${styles.btn} ${styles.btnSuccess}`}>
                  <Download size={16} />
                  Download CSV
                </button>
              )}
            </div>

            {processedRecords.length === 0 ? (
              <div className={styles.emptyState}>
                <FileSpreadsheet size={48} className={styles.emptyStateIcon} />
                <h3>No Clean Leads Available</h3>
                <p>
                  {file 
                    ? "Click 'Process Dataset' to clean and map leads using Gemini." 
                    : "Upload a messy lead spreadsheet to get started."
                  }
                </p>
              </div>
            ) : (
              <div 
                ref={tableContainerRef} 
                className={styles.virtualViewport} 
                onScroll={handleScroll}
              >
                <table className={styles.virtualTable}>
                    <thead>
                      <tr>
                        <th style={{ width: '15%' }}>NAME</th>
                        <th style={{ width: '20%' }}>EMAIL</th>
                        <th style={{ width: '15%' }}>MOBILE</th>
                        <th style={{ width: '15%' }}>CRM STATUS</th>
                        <th style={{ width: '15%' }}>DATA SOURCE</th>
                        <th style={{ width: '10%' }}>CREATED AT</th>
                        <th style={{ width: '10%' }}>CRM NOTE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Top spacer to pad scroll container */}
                      <tr style={{ height: `${topSpacerHeight}px` }}><td colSpan={7} style={{ border: 'none', padding: 0 }} /></tr>
                      
                      {visibleRows.map((lead, idx) => (
                        <tr key={startIndex + idx} style={{ height: `${ROW_HEIGHT}px` }}>
                          <td title={lead.name}>{lead.name || <em style={{ color: 'var(--text-muted)' }}>None</em>}</td>
                          <td title={lead.email}>{lead.email || <em style={{ color: 'var(--text-muted)' }}>None</em>}</td>
                          <td title={lead.mobile}>{lead.mobile || <em style={{ color: 'var(--text-muted)' }}>None</em>}</td>
                          <td>
                            <span className={`${styles.badge} ${styles[`badgeStatus_${lead.crm_status}`]}`}>
                              {lead.crm_status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td>
                            {lead.data_source ? (
                              <span className={`${styles.badge} ${styles.badgeSource}`}>
                                {lead.data_source}
                              </span>
                            ) : (
                              <em style={{ color: 'var(--text-muted)' }}>Blank</em>
                            )}
                          </td>
                          <td title={lead.created_at}>{lead.created_at.slice(0, 10)}</td>
                          <td title={lead.crm_note}>{lead.crm_note || <em style={{ color: 'var(--text-muted)' }}>Empty</em>}</td>
                        </tr>
                      ))}

                      {/* Bottom spacer to pad scroll container */}
                      <tr style={{ height: `${bottomSpacerHeight}px` }}><td colSpan={7} style={{ border: 'none', padding: 0 }} /></tr>
                    </tbody>
                  </table>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        CRM Lead AI Processor &copy; 2026. Designed with extreme attention to visual excellence.
      </footer>
    </div>
  );
}
