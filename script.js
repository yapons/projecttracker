// Project & Lead Tracker - Main JavaScript File
class ProjectTracker {
    constructor() {
        this.db = null;
        this.currentProjectId = null;
        this.currentMeetingNoteId = null;
        this.currentPaymentId = null;
        this.currentFilter = 'all';
        this.currentSearchQuery = '';
        this.projects = [];
        this.eventsInitialized = false;
        this.loadingProjects = false;
        this.updatingStats = false;
        this.rendering = false;
        this.lastRenderTime = 0;
        this.performanceMode = localStorage.getItem('performanceMode') === 'true';
        this.loadProjectsDebounce = this.debounce(this.loadProjectsInternal.bind(this), 300);
        this.updateStatsDebounce = this.debounce(this.updateStatsInternal.bind(this), 200);
        this.renderProjectsDebounce = this.debounce(this.renderProjectsInternal.bind(this), 100);
        
        // Change tracking for notifications
        this.hasUnsavedChanges = false;
        this.lastBackupTime = null;
        this.changeTimestamp = null;
        
        // Apply performance mode if enabled
        if (this.performanceMode) {
            this.enablePerformanceMode();
        }
        
        this.init();
    }

    async init() {
        console.log('Initializing app...');
        await this.initDB();
        if (!this.eventsInitialized) {
            this.bindEvents();
            this.eventsInitialized = true;
        }
        
        // Load change tracking state
        this.loadChangeTrackingState();
        
        await this.loadProjectsInternal();
        this.updateStatsInternal();
        
        // Update notification status
        this.updateNotificationStatus();
        
        // Check for performance issues after initialization
        this.checkPerformance();
        
        console.log('App initialization complete');
    }

    // Debounce utility function
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    // Initialize IndexedDB
    async initDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('ProjectTrackerDB', 1);
            
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve();
            };
            
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                
                // Create projects object store
                if (!db.objectStoreNames.contains('projects')) {
                    const projectStore = db.createObjectStore('projects', { 
                        keyPath: 'id', 
                        autoIncrement: true 
                    });
                    projectStore.createIndex('status', 'status', { unique: false });
                    projectStore.createIndex('clientName', 'clientName', { unique: false });
                }
            };
        });
    }

    // Bind event listeners
    bindEvents() {
        // Prevent double binding
        if (this.eventsInitialized) {
            console.log('Events already initialized, skipping...');
            return;
        }

        console.log('Initializing events...');

        // Modal controls
        document.querySelectorAll('.modal-close').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const modal = e.target.closest('.modal');
                
                // Special handling for project modal cancel
                if (modal.id === 'projectModal') {
                    this.cancelProjectEdit();
                } else if (modal.id === 'meetingModal') {
                    this.cancelMeetingEdit();
                } else if (modal.id === 'paymentModal') {
                    this.cancelPaymentEdit();
                } else {
                    this.closeModal(modal.id);
                }
            });
        });

        // Close modal when clicking outside
        document.querySelectorAll('.modal').forEach(modal => {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    if (modal.id === 'projectModal') {
                        this.cancelProjectEdit();
                    } else if (modal.id === 'meetingModal') {
                        this.cancelMeetingEdit();
                    } else if (modal.id === 'paymentModal') {
                        this.cancelPaymentEdit();
                    } else {
                        this.closeModal(modal.id);
                    }
                }
            });
        });

        // Dropdown positioning (one-time setup)
        const dropdown = document.querySelector('.dropdown');
        const dropdownContent = document.querySelector('.dropdown-content');
        
        if (dropdown && dropdownContent && !dropdown.hasAttribute('data-positioned')) {
            const positionDropdown = () => {
                const rect = dropdown.getBoundingClientRect();
                dropdownContent.style.top = `${rect.bottom + 8}px`;
                dropdownContent.style.right = `${window.innerWidth - rect.right}px`;
                dropdownContent.style.left = 'auto';
            };

            dropdown.addEventListener('mouseenter', positionDropdown);
            dropdown.setAttribute('data-positioned', 'true');
        }

        // Add project button
        document.getElementById('addProjectBtn').addEventListener('click', () => {
            this.openProjectModal();
        });

        // Project form submission
        document.getElementById('projectForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveProject();
        });

        // Meeting form submission
        const meetingForm = document.getElementById('meetingForm');
        if (meetingForm) {
            meetingForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.saveMeetingNote();
            });
        }

        // Payment form submission
        const paymentForm = document.getElementById('paymentForm');
        if (paymentForm) {
            paymentForm.addEventListener('submit', (e) => {
                console.log('Payment form submit event triggered');
                e.preventDefault();
                this.savePayment();
            });
            console.log('Payment form event listener attached successfully');
        } else {
            console.error('Payment form not found during event binding');
        }

        // Filter buttons
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.setFilter(e.target.dataset.status);
            });
        });

        // Search functionality
        const searchInput = document.getElementById('projectSearch');
        const clearSearchBtn = document.getElementById('clearSearch');
        
        if (searchInput) {
            // Search input with debouncing
            let searchTimeout;
            searchInput.addEventListener('input', (e) => {
                clearTimeout(searchTimeout);
                searchTimeout = setTimeout(() => {
                    this.setSearchQuery(e.target.value);
                }, 300);
                
                // Show/hide clear button
                if (clearSearchBtn) {
                    if (e.target.value.length > 0) {
                        clearSearchBtn.classList.add('visible');
                    } else {
                        clearSearchBtn.classList.remove('visible');
                    }
                }
            });
            
            // Clear search functionality
            if (clearSearchBtn) {
                clearSearchBtn.addEventListener('click', () => {
                    searchInput.value = '';
                    clearSearchBtn.classList.remove('visible');
                    this.setSearchQuery('');
                });
            }
            
            // Search on Enter key
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.setSearchQuery(searchInput.value);
                }
            });
        }

        // Export/Import functionality
        document.getElementById('exportBtn').addEventListener('click', () => {
            this.exportData();
        });

        document.getElementById('importBtn').addEventListener('click', () => {
            document.getElementById('importFile').click();
        });

        document.getElementById('importFile').addEventListener('change', (e) => {
            this.importData(e.target.files[0]);
        });

        // Notification status click handler
        const notificationStatus = document.getElementById('notificationStatus');
        if (notificationStatus) {
            notificationStatus.addEventListener('click', () => {
                if (this.hasUnsavedChanges) {
                    const shouldBackup = confirm('You have unsaved changes. Would you like to backup your data now?');
                    if (shouldBackup) {
                        this.exportData();
                    }
                } else {
                    this.showNotification('Your data is up to date!', 'success');
                }
            });
            notificationStatus.style.cursor = 'pointer';
            notificationStatus.title = 'Click to backup data or check status';
        }

        // Project card click delegation (one-time setup)
        const projectsGrid = document.getElementById('projectsGrid');
        if (projectsGrid && !projectsGrid.hasAttribute('data-delegated')) {
            projectsGrid.addEventListener('click', (e) => {
                const projectCard = e.target.closest('.project-card');
                if (projectCard) {
                    const projectId = parseInt(projectCard.dataset.projectId);
                    if (projectId) {
                        this.showProjectDetail(projectId);
                    }
                }
            });
            projectsGrid.setAttribute('data-delegated', 'true');
        }
        document.addEventListener('click', (e) => {
            if (e.target.id === 'addMeetingBtn') {
                this.openMeetingModal();
            }
            if (e.target.id === 'addPaymentBtn') {
                this.openPaymentModal();
            }
            if (e.target.id === 'editProjectBtn') {
                this.editCurrentProject();
            }
            if (e.target.id === 'deleteProjectBtn') {
                this.deleteCurrentProject();
            }
            
            // Fallback for payment save button if form submission doesn't work
            if (e.target.type === 'submit' && e.target.textContent.includes('Save Payment')) {
                console.log('Payment save button clicked directly');
                e.preventDefault();
                this.savePayment();
                return;
            }
            
            // Handle meeting note edit/delete buttons
            const btnIcon = e.target.closest('.btn-icon');
            if (btnIcon) {
                const action = btnIcon.dataset.action;
                const noteId = parseInt(btnIcon.dataset.noteId);
                const paymentId = parseInt(btnIcon.dataset.paymentId);
                
                if (action === 'edit' && noteId) {
                    this.editMeetingNote(noteId);
                } else if (action === 'delete' && noteId) {
                    this.deleteMeetingNote(noteId);
                } else if (action === 'edit' && paymentId) {
                    this.editPayment(paymentId);
                } else if (action === 'delete' && paymentId) {
                    this.deletePayment(paymentId);
                }
            }
        });

        // Escape key to close modals
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                // Check which modals are open and close them appropriately
                const openModals = document.querySelectorAll('.modal[style*="display: block"]');
                if (openModals.length > 0) {
                    const topModal = Array.from(openModals).pop(); // Get the top-most modal
                    
                    if (topModal.id === 'projectModal') {
                        this.cancelProjectEdit();
                    } else if (topModal.id === 'meetingModal') {
                        this.cancelMeetingEdit();
                    } else if (topModal.id === 'paymentModal') {
                        this.cancelPaymentEdit();
                    } else {
                        this.closeModal(topModal.id);
                    }
                }
            }
        });
    }

    // Database Operations
    async saveProjectToDB(project) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['projects'], 'readwrite');
            const store = transaction.objectStore('projects');
            
            const request = project.id ? store.put(project) : store.add(project);
            
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async getProjectsFromDB() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['projects'], 'readonly');
            const store = transaction.objectStore('projects');
            const request = store.getAll();
            
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async deleteProjectFromDB(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['projects'], 'readwrite');
            const store = transaction.objectStore('projects');
            const request = store.delete(id);
            
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // Project Operations
    async saveProject() {
        const formData = new FormData(document.getElementById('projectForm'));
        const project = {
            clientName: formData.get('clientName'),
            projectName: formData.get('projectName'),
            projectValue: parseFloat(formData.get('projectValue')),
            status: formData.get('status'),
            meetingNotes: [],
            payments: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        // If editing existing project
        if (this.currentProjectId) {
            project.id = this.currentProjectId;
            const existingProject = this.projects.find(p => p.id === this.currentProjectId);
            if (existingProject) {
                project.meetingNotes = existingProject.meetingNotes || [];
                project.payments = existingProject.payments || [];
                project.createdAt = existingProject.createdAt;
            }
        }

        try {
            const savedId = await this.saveProjectToDB(project);
            if (!project.id) {
                project.id = savedId;
            }

            await this.loadProjects();
            this.updateStats();
            this.markDataChanged(); // Track changes
            this.closeModal('projectModal');
            this.showNotification('Project saved successfully!', 'success');
            
            // Reset form only
            document.getElementById('projectForm').reset();
            
            // If we were editing an existing project, return to detail view
            if (project.id && this.currentProjectId) {
                setTimeout(() => {
                    this.showProjectDetail(project.id);
                }, 100); // Small delay to let modal close
            } else {
                // For new projects, reset currentProjectId
                this.currentProjectId = null;
            }
        } catch (error) {
            console.error('Error saving project:', error);
            this.showNotification('Error saving project!', 'error');
        }
    }

    async loadProjectsInternal() {
        if (this.loadingProjects) {
            console.log('Already loading projects, returning...');
            return;
        }
        
        try {
            this.loadingProjects = true;
            console.log('Loading projects from DB...');
            this.projects = await this.getProjectsFromDB();
            
            // Use requestAnimationFrame to prevent render blocking
            requestAnimationFrame(() => {
                this.renderProjects();
            });
            
            console.log('Projects loaded:', this.projects.length);
        } catch (error) {
            console.error('Error loading projects:', error);
            this.showNotification('Error loading projects!', 'error');
        } finally {
            this.loadingProjects = false;
        }
    }

    // Debounced version to prevent rapid successive calls
    loadProjects() {
        if (this.loadingProjects) {
            console.log('Already loading projects, skipping...');
            return;
        }
        this.loadProjectsDebounce();
    }

    async deleteCurrentProject() {
        if (!this.currentProjectId) return;

        const confirmed = confirm('Are you sure you want to delete this project? This action cannot be undone.');
        if (!confirmed) return;

        try {
            await this.deleteProjectFromDB(this.currentProjectId);
            await this.loadProjects();
            this.updateStats();
            this.markDataChanged(); // Track changes
            this.closeModal('projectDetailModal');
            this.showNotification('Project deleted successfully!', 'success');
        } catch (error) {
            console.error('Error deleting project:', error);
            this.showNotification('Error deleting project!', 'error');
        }
    }

    // Meeting Notes Operations
    async saveMeetingNote() {
        if (!this.currentProjectId) return;

        const formData = new FormData(document.getElementById('meetingForm'));
        const meetingNote = {
            id: this.currentMeetingNoteId || Date.now(),
            meetingDate: formData.get('meetingDate'),
            discussionPoints: formData.get('discussionPoints'),
            followUp: formData.get('followUp'),
            createdAt: this.currentMeetingNoteId ? undefined : new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        // Remove undefined properties
        Object.keys(meetingNote).forEach(key => 
            meetingNote[key] === undefined && delete meetingNote[key]
        );

        try {
            const project = this.projects.find(p => p.id === this.currentProjectId);
            if (!project) {
                throw new Error('Project not found');
            }

            if (!project.meetingNotes) {
                project.meetingNotes = [];
            }

            if (this.currentMeetingNoteId) {
                // Update existing note
                const noteIndex = project.meetingNotes.findIndex(n => n.id === this.currentMeetingNoteId);
                if (noteIndex !== -1) {
                    // Preserve original createdAt
                    meetingNote.createdAt = project.meetingNotes[noteIndex].createdAt;
                    project.meetingNotes[noteIndex] = meetingNote;
                }
            } else {
                // Add new note
                project.meetingNotes.push(meetingNote);
            }
            
            project.updatedAt = new Date().toISOString();

            await this.saveProjectToDB(project);
            await this.loadProjects();
            this.markDataChanged(); // Track changes
            
            this.closeModal('meetingModal');
            this.showProjectDetail(this.currentProjectId); // Refresh detail view
            this.showNotification(this.currentMeetingNoteId ? 'Meeting note updated successfully!' : 'Meeting note added successfully!', 'success');
            
            // Reset form and current note ID
            document.getElementById('meetingForm').reset();
            this.currentMeetingNoteId = null;
        } catch (error) {
            console.error('Error saving meeting note:', error);
            this.showNotification('Error saving meeting note!', 'error');
        }
    }

    editMeetingNote(noteId) {
        if (!this.currentProjectId) return;
        
        const project = this.projects.find(p => p.id === this.currentProjectId);
        if (!project || !project.meetingNotes) return;
        
        const note = project.meetingNotes.find(n => n.id === noteId);
        if (!note) return;
        
        this.currentMeetingNoteId = noteId;
        
        // Populate form with note data
        document.getElementById('meetingDate').value = note.meetingDate;
        document.getElementById('discussionPoints').value = note.discussionPoints;
        document.getElementById('followUp').value = note.followUp;
        
        // Update modal title
        document.querySelector('#meetingModal .modal-header h3').innerHTML = '<i class="fas fa-edit"></i> Edit Meeting Note';
        
        this.openMeetingModal();
    }

    async deleteMeetingNote(noteId) {
        if (!this.currentProjectId) return;
        
        const confirmed = confirm('Are you sure you want to delete this meeting note?');
        if (!confirmed) return;
        
        try {
            const project = this.projects.find(p => p.id === this.currentProjectId);
            if (!project || !project.meetingNotes) return;
            
            project.meetingNotes = project.meetingNotes.filter(n => n.id !== noteId);
            project.updatedAt = new Date().toISOString();
            
            await this.saveProjectToDB(project);
            await this.loadProjects();
            this.markDataChanged(); // Track changes
            
            this.showProjectDetail(this.currentProjectId); // Refresh detail view
            this.showNotification('Meeting note deleted successfully!', 'success');
        } catch (error) {
            console.error('Error deleting meeting note:', error);
            this.showNotification('Error deleting meeting note!', 'error');
        }
    }

    // Payment Operations
    async savePayment() {
        console.log('savePayment() called');
        console.log('currentProjectId:', this.currentProjectId);
        console.log('currentPaymentId:', this.currentPaymentId);
        
        if (!this.currentProjectId) {
            console.error('No currentProjectId set');
            this.showNotification('No project selected!', 'error');
            return;
        }
        
        const formData = new FormData(document.getElementById('paymentForm'));
        console.log('Form data collected:', {
            amount: formData.get('paymentAmount'),
            date: formData.get('paymentDate'),
            method: formData.get('paymentMethod'),
            notes: formData.get('paymentNotes')
        });
        
        const payment = {
            id: this.currentPaymentId || Date.now(),
            amount: parseFloat(formData.get('paymentAmount')),
            date: formData.get('paymentDate'),
            method: formData.get('paymentMethod'),
            notes: formData.get('paymentNotes'),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        try {
            const project = this.projects.find(p => p.id === this.currentProjectId);
            if (!project) {
                console.error('Project not found:', this.currentProjectId);
                this.showNotification('Project not found! Please refresh and try again.', 'error');
                return;
            }
            
            if (!project.payments) {
                project.payments = [];
            }

            // If editing existing payment
            if (this.currentPaymentId) {
                const paymentIndex = project.payments.findIndex(p => p.id === this.currentPaymentId);
                if (paymentIndex !== -1) {
                    // Preserve original creation time
                    payment.createdAt = project.payments[paymentIndex].createdAt;
                    project.payments[paymentIndex] = payment;
                }
            } else {
                // Add new payment
                project.payments.push(payment);
            }

            project.updatedAt = new Date().toISOString();
            
            await this.saveProjectToDB(project);
            await this.loadProjects();
            this.markDataChanged(); // Track changes
            
            const savedProjectId = this.currentProjectId; // Preserve project ID
            this.hidePaymentModal();
            
            // Small delay to ensure modal is closed before refreshing detail view
            setTimeout(() => {
                this.showProjectDetail(savedProjectId);
            }, 100);
            
            this.showNotification('Payment saved successfully!', 'success');
        } catch (error) {
            console.error('Error saving payment:', error);
            this.showNotification('Error saving payment!', 'error');
        }
    }

    editPayment(paymentId) {
        console.log('editPayment called with paymentId:', paymentId, 'currentProjectId:', this.currentProjectId);
        
        if (!this.currentProjectId) {
            this.showNotification('No project selected!', 'error');
            return;
        }
        
        const project = this.projects.find(p => p.id === this.currentProjectId);
        if (!project || !project.payments) {
            this.showNotification('Project not found!', 'error');
            return;
        }
        
        const payment = project.payments.find(p => p.id === paymentId);
        if (!payment) {
            this.showNotification('Payment not found!', 'error');
            return;
        }
        
        this.currentPaymentId = paymentId;
        
        // Ensure payment modal appears above other modals
        const paymentModal = document.getElementById('paymentModal');
        if (paymentModal) {
            paymentModal.style.setProperty('z-index', '6000', 'important');
            console.log('Payment modal z-index set to 6000 for edit');
        }
        
        // Populate form
        document.getElementById('paymentAmount').value = payment.amount;
        document.getElementById('paymentDate').value = payment.date;
        document.getElementById('paymentMethod').value = payment.method;
        document.getElementById('paymentNotes').value = payment.notes;
        
        // Update modal title
        document.getElementById('paymentModalTitle').innerHTML = '<i class="fas fa-edit"></i> Edit Payment';
        
        this.openModal('paymentModal');
    }

    async deletePayment(paymentId) {
        if (!this.currentProjectId) return;
        
        const confirmed = confirm('Are you sure you want to delete this payment?');
        if (!confirmed) return;
        
        try {
            const project = this.projects.find(p => p.id === this.currentProjectId);
            if (!project || !project.payments) return;
            
            project.payments = project.payments.filter(p => p.id !== paymentId);
            project.updatedAt = new Date().toISOString();
            
            await this.saveProjectToDB(project);
            await this.loadProjects();
            
            this.showProjectDetail(this.currentProjectId); // Refresh detail view
            this.showNotification('Payment deleted successfully!', 'success');
        } catch (error) {
            console.error('Error deleting payment:', error);
            this.showNotification('Error deleting payment!', 'error');
        }
    }

    calculateTotalPaid(payments) {
        if (!payments || payments.length === 0) return 0;
        return payments.reduce((total, payment) => total + payment.amount, 0);
    }

    // UI Operations
    renderProjects() {
        // Throttle rendering to prevent visual loop
        const now = Date.now();
        if (this.rendering || (now - this.lastRenderTime < 50)) {
            console.log('Rendering throttled to prevent loop');
            return;
        }
        this.renderProjectsDebounce();
    }

    renderProjectsInternal() {
        if (this.rendering) {
            console.log('Already rendering, skipping...');
            return;
        }
        
        try {
            this.rendering = true;
            this.lastRenderTime = Date.now();
            console.log('Rendering projects...');
            
            const grid = document.getElementById('projectsGrid');
            if (!grid) {
                console.error('Projects grid not found');
                return;
            }
            
            const filteredProjects = this.filterProjects(this.projects);

            if (filteredProjects.length === 0) {
                const isSearching = this.currentSearchQuery.length > 0;
                const isFiltering = this.currentFilter !== 'all';
                
                let emptyMessage = '';
                if (isSearching && isFiltering) {
                    emptyMessage = `No projects found for "${this.currentSearchQuery}" in ${this.currentFilter} status`;
                } else if (isSearching) {
                    emptyMessage = `No projects found for "${this.currentSearchQuery}"`;
                } else if (isFiltering) {
                    emptyMessage = `No ${this.currentFilter} projects found`;
                } else {
                    emptyMessage = 'No projects found. Click "Add Project" to create your first project.';
                }
                
                grid.innerHTML = `
                    <div class="empty-state" style="grid-column: 1 / -1;">
                        <i class="fas fa-search" style="font-size: 3rem; margin-bottom: 15px; color: var(--text-secondary);"></i>
                        <h3>No Results</h3>
                        <p>${emptyMessage}</p>
                        ${isSearching || isFiltering ? '<p><button onclick="ProjectTracker.clearFilters()" class="btn btn-sm btn-secondary">Clear Filters & Search</button></p>' : ''}
                    </div>
                `;
                return;
            }

            grid.innerHTML = filteredProjects.map(project => `
                <div class="project-card fade-in" data-project-id="${project.id}">
                    <div class="project-header">
                        <div>
                            <h3 class="project-title">${this.escapeHtml(project.projectName)}</h3>
                            <p class="project-client">${this.escapeHtml(project.clientName)}</p>
                        </div>
                        <div class="project-value">Rp${this.formatCompactNumber(project.projectValue)}</div>
                    </div>
                    <div class="project-meta">
                        <span class="status-badge status-${project.status.toLowerCase()}">${project.status}</span>
                        <div class="project-details-row">
                            <span class="meeting-count">
                                <i class="fas fa-sticky-note"></i>
                                ${(project.meetingNotes || []).length} notes
                            </span>
                            <span class="payment-count">
                                <i class="fas fa-money-bill-wave"></i>
                                ${(() => {
                                    const totalPaid = this.calculateTotalPaid(project.payments || []);
                                    const remaining = project.projectValue - totalPaid;
                                    if (remaining <= 0) {
                                        return `Rp${this.formatCompactNumber(totalPaid)} - Paid in Full`;
                                    } else {
                                        const percentage = ((remaining / project.projectValue) * 100).toFixed(0);
                                        return `Rp${this.formatCompactNumber(totalPaid)} paid, ${percentage}% pending`;
                                    }
                                })()}
                            </span>
                        </div>
                    </div>
                </div>
            `).join('');
            
            console.log('Projects rendered successfully');
        } catch (error) {
            console.error('Error rendering projects:', error);
        } finally {
            this.rendering = false;
        }
    }

    showProjectDetail(projectId) {
        const project = this.projects.find(p => p.id === projectId);
        if (!project) return;

        this.currentProjectId = projectId;
        
        // Ensure project detail modal has correct z-index
        const detailModal = document.getElementById('projectDetailModal');
        if (detailModal) {
            detailModal.style.zIndex = '5100';
        }

        // Update project info
        document.getElementById('detailTitle').innerHTML = `<i class="fas fa-eye"></i> ${this.escapeHtml(project.projectName)}`;
        document.getElementById('detailClient').textContent = project.clientName;
        document.getElementById('detailProject').textContent = project.projectName;
        document.getElementById('detailValue').textContent = `Rp${this.formatNumber(project.projectValue)}`;
        
        // Calculate payment info
        const totalPaid = this.calculateTotalPaid(project.payments || []);
        const remaining = project.projectValue - totalPaid;
        
        document.getElementById('detailPaid').textContent = `Rp${this.formatNumber(totalPaid)}`;
        
        // Update remaining amount with descriptive text
        const remainingEl = document.getElementById('detailRemaining');
        if (remaining <= 0) {
            remainingEl.textContent = `Rp${this.formatNumber(Math.abs(remaining))} - Fully Paid`;
            remainingEl.className = 'text-success';
        } else {
            const percentage = ((remaining / project.projectValue) * 100).toFixed(1);
            remainingEl.textContent = `Rp${this.formatNumber(remaining)} (${percentage}% pending from client)`;
            if (remaining < project.projectValue * 0.3) {
                remainingEl.className = 'text-warning';
            } else {
                remainingEl.className = 'text-danger';
            }
        }
        
        const statusBadge = document.getElementById('detailStatus');
        statusBadge.textContent = project.status;
        statusBadge.className = `status-badge status-${project.status.toLowerCase()}`;

        // Render payments
        this.renderPayments(project.payments || []);
        
        // Render meeting notes
        this.renderMeetingNotes(project.meetingNotes || []);

        this.openModal('projectDetailModal');
    }

    renderMeetingNotes(notes) {
        const container = document.getElementById('meetingNotesList');
        
        if (notes.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-sticky-note"></i>
                    <h3>No meeting notes yet</h3>
                    <p>Add your first note to get started!</p>
                </div>
            `;
            return;
        }

        // Sort notes by date (newest first)
        const sortedNotes = notes.sort((a, b) => new Date(b.meetingDate) - new Date(a.meetingDate));

        container.innerHTML = sortedNotes.map(note => `
            <div class="meeting-note-item">
                <div class="note-header">
                    <span class="note-date">${this.formatDate(note.meetingDate)}</span>
                    <div class="note-actions">
                        <button class="btn-icon" data-action="edit" data-note-id="${note.id}" title="Edit Note">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon" data-action="delete" data-note-id="${note.id}" title="Delete Note">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </div>
                <div class="note-section">
                    <h4>Discussion Points</h4>
                    <p>${this.escapeHtml(note.discussionPoints).replace(/\n/g, '<br>')}</p>
                </div>
                <div class="note-section">
                    <h4>Results/Follow-up</h4>
                    <p>${this.escapeHtml(note.followUp).replace(/\n/g, '<br>')}</p>
                </div>
            </div>
        `).join('');
    }

    renderPayments(payments) {
        const container = document.getElementById('paymentList');
        
        if (payments.length === 0) {
            container.innerHTML = `
                <div class="payment-empty">
                    <i class="fas fa-money-bill-wave"></i>
                    <p>No payments recorded yet. Start tracking client payments to monitor project cash flow and remaining balances!</p>
                </div>
            `;
            return;
        }

        // Sort payments by date (newest first)
        const sortedPayments = payments.sort((a, b) => new Date(b.date) - new Date(a.date));

        container.innerHTML = sortedPayments.map(payment => `
            <div class="payment-item">
                <div class="payment-header">
                    <div>
                        <div class="payment-amount">Rp${this.formatNumber(payment.amount)}</div>
                        <div class="payment-date">${this.formatDate(payment.date)}</div>
                    </div>
                    <div class="payment-actions">
                        <button class="btn-icon" data-action="edit" data-payment-id="${payment.id}" title="Edit Payment">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon" data-action="delete" data-payment-id="${payment.id}" title="Delete Payment">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </div>
                <div class="payment-method">${payment.method}</div>
                ${payment.notes ? `<div class="payment-notes">${this.escapeHtml(payment.notes).replace(/\n/g, '<br>')}</div>` : ''}
            </div>
        `).join('');
    }

    updateStats() {
        if (this.updatingStats) {
            console.log('Already updating stats, skipping...');
            return;
        }
        this.updateStatsDebounce();
    }

    updateStatsInternal() {
        if (this.updatingStats) {
            console.log('Already updating stats internal, returning...');
            return;
        }
        
        try {
            this.updatingStats = true;
            console.log('Updating stats...');
            
            const stats = this.projects.reduce((acc, project) => {
                acc[project.status] = (acc[project.status] || 0) + 1;
                return acc;
            }, {});

            document.getElementById('leadsCount').textContent = stats.Leads || 0;
            document.getElementById('negotiationCount').textContent = stats.Negotiation || 0;
            document.getElementById('productionCount').textContent = stats.Production || 0;
            document.getElementById('closingCount').textContent = stats.Closing || 0;
            
            console.log('Stats updated');
        } catch (error) {
            console.error('Error updating stats:', error);
        } finally {
            this.updatingStats = false;
        }
    }

    setFilter(status) {
        this.currentFilter = status;
        
        // Update filter buttons
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        document.querySelector(`[data-status="${status}"]`).classList.add('active');
        
        // Use throttled rendering for filter changes
        requestAnimationFrame(() => {
            this.renderProjects();
        });
    }

    setSearchQuery(query) {
        this.currentSearchQuery = query.toLowerCase().trim();
        console.log('Search query set:', this.currentSearchQuery);
        
        // Add searching state for loading animation
        const searchContainer = document.querySelector('.search-container');
        if (searchContainer) {
            searchContainer.classList.add('searching');
        }
        
        // Use throttled rendering for search changes with debounce
        if (this.searchTimeout) {
            clearTimeout(this.searchTimeout);
        }
        
        this.searchTimeout = setTimeout(() => {
            requestAnimationFrame(() => {
                this.renderProjects();
                
                // Remove searching state
                if (searchContainer) {
                    searchContainer.classList.remove('searching');
                }
            });
        }, 200);
    }

    filterProjects(projects) {
        let filteredProjects = projects;
        
        // Apply status filter
        if (this.currentFilter !== 'all') {
            filteredProjects = filteredProjects.filter(p => p.status === this.currentFilter);
        }
        
        // Apply search filter
        if (this.currentSearchQuery) {
            filteredProjects = filteredProjects.filter(project => {
                const searchableText = `
                    ${project.projectName} 
                    ${project.clientName} 
                    ${project.status}
                `.toLowerCase();
                
                return searchableText.includes(this.currentSearchQuery);
            });
        }
        
        return filteredProjects;
    }

    clearFilters() {
        // Clear search input
        const searchInput = document.getElementById('projectSearch');
        if (searchInput) {
            searchInput.value = '';
        }
        
        // Clear search query
        this.currentSearchQuery = '';
        
        // Reset to "All" filter
        this.setFilter('all');
        
        // Hide clear search button
        const clearSearchBtn = document.getElementById('clearSearch');
        if (clearSearchBtn) {
            clearSearchBtn.classList.remove('visible');
        }
        
        console.log('All filters and search cleared');
    }

    // Make clearFilters accessible globally for onclick handlers
    static clearFilters() {
        if (window.app) {
            window.app.clearFilters();
        }
    }

    // Modal Operations
    openModal(modalId) {
        const modal = document.getElementById(modalId);
        modal.style.display = 'block';
        
        // Only set body overflow to hidden if no other modals are open
        const openModals = document.querySelectorAll('.modal[style*="display: block"]');
        if (openModals.length <= 1) {
            document.body.style.overflow = 'hidden';
        }
        
        // Focus first input if it exists
        setTimeout(() => {
            const firstInput = modal.querySelector('input, textarea, select');
            if (firstInput) firstInput.focus();
        }, 100);
    }

    closeModal(modalId) {
        const modal = document.getElementById(modalId);
        modal.style.display = 'none';
        
        // Reset z-index when closing
        if (modalId === 'meetingModal') {
            modal.style.zIndex = '5200';
            // Reset meeting note editing state
            this.currentMeetingNoteId = null;
            document.querySelector('#meetingModal .modal-header h3').innerHTML = '<i class="fas fa-sticky-note"></i> Add Meeting Note';
        }
        
        if (modalId === 'paymentModal') {
            modal.style.zIndex = '5000';
            // Payment state is handled by cancelPaymentEdit, don't reset currentProjectId here
            console.log('Payment modal closed, keeping currentProjectId:', this.currentProjectId);
        }
        
        if (modalId === 'projectModal') {
            // Only reset form if we're not going back to detail view
            // The saveProject function will handle navigation back to detail view
            modal.style.zIndex = '5000';
        }
        
        // Check if any modals are still open
        const openModals = document.querySelectorAll('.modal[style*="display: block"]');
        if (openModals.length === 0) {
            document.body.style.overflow = 'auto';
            // Only reset currentProjectId when ALL modals are closed
            if (modalId === 'projectDetailModal') {
                console.log('All modals closed, resetting currentProjectId');
                this.currentProjectId = null;
            }
        } else {
            console.log('Other modals still open:', openModals.length);
        }
    }

    closeAllModals() {
        document.querySelectorAll('.modal').forEach(modal => {
            modal.style.display = 'none';
            // Reset z-index to default values
            if (modal.id === 'meetingModal') {
                modal.style.zIndex = '5200';
            } else if (modal.id === 'projectDetailModal') {
                modal.style.zIndex = '5100';
            } else if (modal.id === 'projectModal') {
                modal.style.zIndex = '5000';
            }
        });
        document.body.style.overflow = 'auto';
        
        // Reset all states
        this.currentProjectId = null;
        this.currentMeetingNoteId = null;
        
        // Reset meeting modal title
        const meetingModalTitle = document.querySelector('#meetingModal .modal-header h3');
        if (meetingModalTitle) {
            meetingModalTitle.innerHTML = '<i class="fas fa-sticky-note"></i> Add Meeting Note';
        }
        
        // Reset project modal title and form
        const projectModalTitle = document.querySelector('#projectModal .modal-header h3');
        if (projectModalTitle) {
            projectModalTitle.innerHTML = '<i class="fas fa-plus"></i> Add New Project';
        }
        document.getElementById('projectForm').reset();
    }

    openProjectModal(projectId = null) {        
        // Ensure project modal has correct z-index
        const projectModal = document.getElementById('projectModal');
        if (projectModal) {
            projectModal.style.zIndex = '5000';
        }
        
        if (projectId) {
            // Edit mode - always set the currentProjectId for editing
            this.currentProjectId = projectId;
            
            const project = this.projects.find(p => p.id === projectId);
            if (project) {
                document.getElementById('modalTitle').innerHTML = '<i class="fas fa-edit"></i> Edit Project';
                document.getElementById('clientName').value = project.clientName;
                document.getElementById('projectName').value = project.projectName;
                document.getElementById('projectValue').value = project.projectValue;
                document.getElementById('status').value = project.status;
            }
        } else {
            // Add mode - reset currentProjectId for new project
            this.currentProjectId = null;
            document.getElementById('modalTitle').innerHTML = '<i class="fas fa-plus"></i> Add New Project';
            document.getElementById('projectForm').reset();
        }
        
        this.openModal('projectModal');
    }

    openMeetingModal() {
        // Ensure meeting modal appears above other modals
        const meetingModal = document.getElementById('meetingModal');
        if (meetingModal) {
            meetingModal.style.zIndex = '6000';
        }
        
        // Only reset form if not editing
        if (!this.currentMeetingNoteId) {
            document.getElementById('meetingForm').reset();
            // Set today's date as default
            document.getElementById('meetingDate').value = new Date().toISOString().split('T')[0];
            // Reset modal title
            document.querySelector('#meetingModal .modal-header h3').innerHTML = '<i class="fas fa-sticky-note"></i> Add Meeting Note';
        }
        
        this.openModal('meetingModal');
    }

    editCurrentProject() {
        if (!this.currentProjectId) {
            this.showNotification('No project selected for editing!', 'error');
            return;
        }
        
        // Store the project ID before closing modal
        const projectIdToEdit = this.currentProjectId;
        
        // Close detail modal without resetting currentProjectId
        const modal = document.getElementById('projectDetailModal');
        modal.style.display = 'none';
        
        // Open edit modal with the project ID
        this.openProjectModal(projectIdToEdit);
    }

    cancelProjectEdit() {
        // Reset form
        document.getElementById('projectForm').reset();
        document.getElementById('modalTitle').innerHTML = '<i class="fas fa-plus"></i> Add New Project';
        
        // If we have a currentProjectId, it means we were editing, so return to detail view
        if (this.currentProjectId) {
            const projectIdToReturn = this.currentProjectId;
            this.closeModal('projectModal');
            setTimeout(() => {
                this.showProjectDetail(projectIdToReturn);
            }, 100);
        } else {
            // Otherwise just close the modal
            this.closeModal('projectModal');
        }
    }

    cancelMeetingEdit() {
        // Reset form and state
        document.getElementById('meetingForm').reset();
        document.querySelector('#meetingModal .modal-header h3').innerHTML = '<i class="fas fa-sticky-note"></i> Add Meeting Note';
        this.currentMeetingNoteId = null;
        
        // Close the modal
        this.closeModal('meetingModal');
    }

    // Payment Modal Methods
    openPaymentModal() {
        console.log('openPaymentModal called, currentProjectId:', this.currentProjectId);
        
        // Reset currentPaymentId for new payment
        this.currentPaymentId = null;
        
        // Ensure payment modal appears above other modals
        const paymentModal = document.getElementById('paymentModal');
        if (paymentModal) {
            paymentModal.style.setProperty('z-index', '6000', 'important');
            console.log('Payment modal z-index set to 6000 for new payment');
        }
        
        // Reset form for new payment
        const form = document.getElementById('paymentForm');
        if (form) {
            form.reset();
            console.log('Payment form reset successfully');
        }
        
        // Set today's date as default
        const dateInput = document.getElementById('paymentDate');
        if (dateInput) {
            dateInput.value = new Date().toISOString().split('T')[0];
        }
        
        // Reset modal title
        const titleElement = document.querySelector('#paymentModal .modal-header h3');
        if (titleElement) {
            titleElement.innerHTML = '<i class="fas fa-money-bill-wave"></i> Add Payment';
        }
        
        this.openModal('paymentModal');
    }

    showPaymentModal() {
        this.openModal('paymentModal');
    }

    hidePaymentModal() {
        this.closeModal('paymentModal');
    }

    cancelPaymentEdit() {
        console.log('cancelPaymentEdit called');
        // Reset form and state
        document.getElementById('paymentForm').reset();
        document.querySelector('#paymentModal .modal-header h3').innerHTML = '<i class="fas fa-money-bill-wave"></i> Add Payment';
        this.currentPaymentId = null;
        console.log('currentPaymentId reset to null');
        
        // Close the modal
        this.closeModal('paymentModal');
    }

    // Data Export/Import
    exportData() {
        const data = {
            projects: this.projects,
            exportDate: new Date().toISOString(),
            version: '1.0'
        };

        const dataStr = JSON.stringify(data, null, 2);
        const dataBlob = new Blob([dataStr], { type: 'application/json' });

        const link = document.createElement('a');
        link.href = URL.createObjectURL(dataBlob);
        link.download = `project-tracker-backup-${new Date().toISOString().split('T')[0]}.json`;
        link.click();

        this.markDataBackedUp(); // Track backup
        this.showNotification('Data exported successfully!', 'success');
    }

    async importData(file) {
        if (!file) return;

        try {
            const text = await file.text();
            const data = JSON.parse(text);

            if (!data.projects || !Array.isArray(data.projects)) {
                throw new Error('Invalid file format');
            }

            const confirmed = confirm(`This will replace all existing data with ${data.projects.length} projects. Continue?`);
            if (!confirmed) return;

            // Clear existing data
            const transaction = this.db.transaction(['projects'], 'readwrite');
            const store = transaction.objectStore('projects');
            await new Promise((resolve, reject) => {
                const request = store.clear();
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });

            // Import new data
            for (const project of data.projects) {
                delete project.id; // Let IndexedDB assign new IDs
                await this.saveProjectToDB(project);
            }

            await this.loadProjects();
            this.updateStats();
            this.markDataBackedUp(); // Mark as backed up after import
            this.showNotification(`Successfully imported ${data.projects.length} projects!`, 'success');

            // Reset file input
            document.getElementById('importFile').value = '';
        } catch (error) {
            console.error('Error importing data:', error);
            this.showNotification('Error importing data! Please check file format.', 'error');
        }
    }

    // Change Tracking Methods
    loadChangeTrackingState() {
        try {
            const saved = localStorage.getItem('changeTracking');
            if (saved) {
                const state = JSON.parse(saved);
                this.hasUnsavedChanges = state.hasUnsavedChanges || false;
                this.lastBackupTime = state.lastBackupTime ? new Date(state.lastBackupTime) : null;
                this.changeTimestamp = state.changeTimestamp ? new Date(state.changeTimestamp) : null;
            }
        } catch (error) {
            console.error('Error loading change tracking state:', error);
        }
    }
    
    saveChangeTrackingState() {
        try {
            const state = {
                hasUnsavedChanges: this.hasUnsavedChanges,
                lastBackupTime: this.lastBackupTime ? this.lastBackupTime.toISOString() : null,
                changeTimestamp: this.changeTimestamp ? this.changeTimestamp.toISOString() : null
            };
            localStorage.setItem('changeTracking', JSON.stringify(state));
        } catch (error) {
            console.error('Error saving change tracking state:', error);
        }
    }
    
    markDataChanged() {
        this.hasUnsavedChanges = true;
        this.changeTimestamp = new Date();
        this.saveChangeTrackingState();
        this.updateNotificationStatus();
        console.log('Data marked as changed at:', this.changeTimestamp);
    }
    
    markDataBackedUp() {
        this.hasUnsavedChanges = false;
        this.lastBackupTime = new Date();
        this.saveChangeTrackingState();
        this.updateNotificationStatus();
        console.log('Data marked as backed up at:', this.lastBackupTime);
    }
    
    updateNotificationStatus() {
        const container = document.getElementById('notificationStatus');
        const badge = document.getElementById('statusBadge');
        const text = document.getElementById('statusText');
        const time = document.getElementById('statusTime');
        
        if (!badge || !text || !time || !container) return;
        
        // Remove all status classes from both container and badge
        container.classList.remove('status-changes', 'status-backed-up', 'status-syncing');
        badge.classList.remove('status-changes', 'status-backed-up', 'status-syncing');
        
        if (this.hasUnsavedChanges) {
            // Show red badge - changes not backed up
            container.classList.add('status-changes');
            badge.classList.add('status-changes');
            text.textContent = 'Changes not backed up';
            container.title = 'Click to backup your changes';
            
            if (this.changeTimestamp) {
                time.textContent = `Changed ${this.formatTimeAgo(this.changeTimestamp)}`;
            } else {
                time.textContent = 'Recently changed';
            }
        } else {
            // Show green badge - backed up
            container.classList.add('status-backed-up');
            badge.classList.add('status-backed-up');
            text.textContent = 'Up to date';
            container.title = 'Your data is backed up and current';
            
            if (this.lastBackupTime) {
                time.textContent = `Backed up ${this.formatTimeAgo(this.lastBackupTime)}`;
            } else {
                time.textContent = 'Just now';
            }
        }
    }
    
    formatTimeAgo(date) {
        const now = new Date();
        const diffInSeconds = Math.floor((now - date) / 1000);
        
        if (diffInSeconds < 60) {
            return 'just now';
        } else if (diffInSeconds < 3600) {
            const minutes = Math.floor(diffInSeconds / 60);
            return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
        } else if (diffInSeconds < 86400) {
            const hours = Math.floor(diffInSeconds / 3600);
            return `${hours} hour${hours === 1 ? '' : 's'} ago`;
        } else {
            const days = Math.floor(diffInSeconds / 86400);
            if (days === 1) {
                return 'yesterday';
            } else if (days < 7) {
                return `${days} days ago`;
            } else {
                return date.toLocaleDateString();
            }
        }
    }

    // Utility functions
    formatNumber(num) {
        return new Intl.NumberFormat('en-US').format(num);
    }

    formatCompactNumber(num) {
        if (num >= 1000000000) {
            return (num / 1000000000).toFixed(num % 1000000000 === 0 ? 0 : 1) + 'B';
        }
        if (num >= 1000000) {
            return (num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1) + 'M';
        }
        if (num >= 1000) {
            return (num / 1000).toFixed(num % 1000 === 0 ? 0 : 1) + 'K';
        }
        return num.toString();
    }

    formatDate(dateStr) {
        return new Date(dateStr).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showNotification(message, type = 'info') {
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: ${type === 'success' ? 'var(--success)' : type === 'error' ? 'var(--danger)' : 'var(--neon-blue)'};
            color: white;
            padding: 15px 20px;
            border-radius: var(--border-radius);
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
            z-index: 3000;
            animation: slideIn 0.3s ease;
            max-width: 300px;
            word-wrap: break-word;
        `;

        const style = document.createElement('style');
        style.textContent = `
            @keyframes slideIn {
                from { transform: translateX(100%); opacity: 0; }
                to { transform: translateX(0); opacity: 1; }
            }
            @keyframes slideOut {
                from { transform: translateX(0); opacity: 1; }
                to { transform: translateX(100%); opacity: 0; }
            }
        `;
        
        if (!document.head.querySelector('style[data-notification]')) {
            style.setAttribute('data-notification', 'true');
            document.head.appendChild(style);
        }

        notification.innerHTML = `
            <div style="display: flex; align-items: center; gap: 10px;">
                <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
                <span>${message}</span>
            </div>
        `;

        document.body.appendChild(notification);

        // Auto remove after 5 seconds
        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => {
                if (notification.parentNode) {
                    notification.parentNode.removeChild(notification);
                }
            }, 300);
        }, 5000);

        // Click to dismiss
        notification.addEventListener('click', () => {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => {
                if (notification.parentNode) {
                    notification.parentNode.removeChild(notification);
                }
            }, 300);
        });
    }
}

// Prevent multiple instances
if (window.app && window.app instanceof ProjectTracker) {
    console.log('App instance already exists, not creating new one');
} else {
    // Initialize the application
    const app = new ProjectTracker();
    
    // Global function for onclick events
    window.app = app;
}