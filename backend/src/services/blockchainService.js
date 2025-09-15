const { ethers } = require('ethers');
const path = require('path');

class BlockchainService {
  constructor() {
    this.provider = null;
    this.wallet = null;
    this.bookingContract = null;
    this.queueContract = null;
    // Simple in-memory object to hold the queues.
    this.queues = {};
    console.log("Initialized with a clean in-memory queue.");
    // In-memory load balancer state: two servers with capacity 1000 each
    this.servers = [
      { id: 1, capacity: 1000, users: new Set() },
      { id: 2, capacity: 1000, users: new Set() },
    ];
    // Map userAddress->serverId
    this.userToServer = new Map();
  }

  async initialize() {
    try {
      // Connect to blockchain network
      const rpcUrl = process.env.RPC_URL || 'http://127.0.0.1:8545';
      this.provider = new ethers.providers.JsonRpcProvider(rpcUrl);

      // Initialize wallet if private key is provided
      if (process.env.PRIVATE_KEY) {
        this.wallet = new ethers.Wallet(process.env.PRIVATE_KEY, this.provider);
      }

      // Load contract ABIs and addresses
      await this.loadContracts();

      console.log('Blockchain service initialized successfully');
    } catch (error) {
      console.error('Error initializing blockchain service:', error);
      throw error;
    }
  }

  async loadContracts() {
    try {
      // Load contract artifacts
      const artifactsPath = path.join(__dirname, '../../../artifacts/contracts');
      
      // Queue Manager contract
      const queueArtifact = require(path.join(artifactsPath, 'QueueManager.sol/QueueManager.json'));
      const queueAddress = process.env.QUEUE_CONTRACT_ADDRESS;
      
      if (queueAddress) {
        this.queueContract = new ethers.Contract(
          queueAddress,
          queueArtifact.abi,
          this.wallet || this.provider
        );
      }

      // Ticket Booking contract
      const bookingArtifact = require(path.join(artifactsPath, 'TicketBooking.sol/TicketBooking.json'));
      const bookingAddress = process.env.BOOKING_CONTRACT_ADDRESS;
      
      if (bookingAddress) {
        this.bookingContract = new ethers.Contract(
          bookingAddress,
          bookingArtifact.abi,
          this.wallet || this.provider
        );
      }
    } catch (error) {
      console.error('Error loading contracts:', error);
      // Don't throw here as contracts might not be deployed yet
    }
  }

  // --- Time-based Queue Simulation (deterministic and robust) ---

  // Ensure per-train queue state exists
  ensureQueueState(trainId) {
    if (!this.queueState) this.queueState = {};
    if (!this.queueState[trainId]) {
      this.queueState[trainId] = {
        queue: [],
        bookingWindowMs: 60000, // 60s (1 minute) window for user to book
        botMinMs: 7000,         // bots take 7-12s to complete
        botMaxMs: 12000,
        frontUser: null,
        turnStartAt: 0,
        frontAdvanceAt: 0,
      };
    }
    return this.queueState[trainId];
  }

  // Note: Auto seeding removed. Queues start empty and are managed via admin.

  // --- Least-connections Load Balancer ---
  pickLeastConnectionsServer() {
    // Choose server with least active users, respecting capacity
    let best = null;
    for (const srv of this.servers) {
      const load = srv.users.size;
      if (load >= srv.capacity) continue;
      if (!best || load < best.users.size) {
        best = srv;
      }
    }
    return best; // null means all at capacity
  }

  assignServerForUser(userAddress) {
    if (this.userToServer.has(userAddress)) {
      const serverId = this.userToServer.get(userAddress);
      const srv = this.servers.find(s => s.id === serverId);
      if (srv) return srv;
    }
    const srv = this.pickLeastConnectionsServer();
    if (!srv) return null;
    srv.users.add(userAddress);
    this.userToServer.set(userAddress, srv.id);
    return srv;
  }

  getServerForUser(userAddress) {
    const serverId = this.userToServer.get(userAddress) || null;
    if (!serverId) return null;
    return this.servers.find(s => s.id === serverId) || null;
  }

  getServerStats() {
    return this.servers.map(s => ({ id: s.id, load: s.users.size, capacity: s.capacity }));
  }

  // Aggregate per-slot counts for a train
  getSlotStats(trainId) {
    const state = this.ensureQueueState(trainId);
    const slotSize = 2000;
    const counts = {};
    state.queue.forEach((_, idx) => {
      const position = idx + 1;
      const slot = Math.floor((position - 1) / slotSize) + 1;
      counts[slot] = (counts[slot] || 0) + 1;
    });
    const slots = Object.keys(counts)
      .map((k) => ({ slot: parseInt(k, 10), users: counts[k] }))
      .sort((a, b) => a.slot - b.slot);
    const now = Date.now();
    const nextSlotDropAt = Math.ceil(now / 60000) * 60000;
    return { slotSize, totalInQueue: state.queue.length, slots, now, nextSlotDropAt };
  }

  // Attempt to even the loads by moving users from busiest to least busy
  rebalanceServers() {
    // Convert sets to arrays for iteration; only adjust metadata, not queues
    const byLoad = [...this.servers].sort((a, b) => b.users.size - a.users.size);
    if (byLoad.length < 2) return this.getServerStats();
    const most = byLoad[0];
    const least = byLoad[byLoad.length - 1];
    while (most.users.size - least.users.size > 1 && least.users.size < least.capacity) {
      // Move an arbitrary user from most to least
      const userToMove = most.users.values().next().value;
      if (!userToMove) break;
      most.users.delete(userToMove);
      least.users.add(userToMove);
      this.userToServer.set(userToMove, least.id);
    }
    return this.getServerStats();
  }

  // Add N bot users into the queue for a train
  addBots(trainId, count = 1, ahead = false) {
    const state = this.ensureQueueState(trainId);
    const created = [];
    for (let i = 0; i < count; i++) {
      const botId = `bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // Assign server for bot if capacity available, else proceed without server
      const srv = this.assignServerForUser(botId);
      if (ahead) {
        // Insert just after the current front to avoid breaking current turn
        if (state.queue.length === 0) {
          state.queue.push(botId);
        } else {
          state.queue.splice(1, 0, botId);
        }
      } else {
        state.queue.push(botId);
      }
      created.push({ id: botId, serverId: srv ? srv.id : null });
    }
    this.updateFrontIfNeeded(trainId);
    return { count: created.length, bots: created };
  }

  // Remove up to N bots from the queue (from end or start)
  removeBots(trainId, count = 1, fromFront = false) {
    const state = this.ensureQueueState(trainId);
    let removed = [];
    for (let i = 0; i < count; i++) {
      let idx = -1;
      if (fromFront) {
        // find first bot from front (including current front if bot)
        idx = state.queue.findIndex(u => typeof u === 'string' && u.startsWith('bot-'));
      } else {
        // find last bot from end
        for (let j = state.queue.length - 1; j >= 0; j--) {
          const u = state.queue[j];
          if (typeof u === 'string' && u.startsWith('bot-')) { idx = j; break; }
        }
      }
      if (idx === -1) break;
      const [botId] = state.queue.splice(idx, 1);
      removed.push(botId);
      // If front changed, reset timers
      if (idx === 0) {
        state.frontUser = null;
        state.turnStartAt = 0;
        state.frontAdvanceAt = 0;
        this.updateFrontIfNeeded(trainId);
      }
      // remove server assignment if any
      const srv = this.getServerForUser(botId);
      if (srv) srv.users.delete(botId);
      this.userToServer.delete(botId);
    }
    return { count: removed.length, bots: removed };
  }

  // Clear the entire queue for a train and release all server assignments for its users
  clearQueue(trainId) {
    const state = this.ensureQueueState(trainId);
    const removedUsers = [...state.queue];
    state.queue = [];
    state.frontUser = null;
    state.turnStartAt = 0;
    state.frontAdvanceAt = 0;
    // Remove server assignments for those users
    for (const u of removedUsers) {
      const srv = this.getServerForUser(u);
      if (srv) srv.users.delete(u);
      this.userToServer.delete(u);
    }
    return { count: removedUsers.length };
  }

  // When the front user changes, reset timers
  updateFrontIfNeeded(trainId) {
    const state = this.ensureQueueState(trainId);
    const front = state.queue[0];
    if (!front) {
      state.frontUser = null;
      state.turnStartAt = 0;
      state.frontAdvanceAt = 0;
      return state;
    }
    if (state.frontUser !== front) {
      state.frontUser = front;
      state.turnStartAt = Date.now();
      const isBot = typeof front === 'string' && front.startsWith('bot');
      if (isBot) {
        const span = state.botMinMs + Math.floor(Math.random() * (state.botMaxMs - state.botMinMs + 1));
        state.frontAdvanceAt = state.turnStartAt + span;
      } else {
        state.frontAdvanceAt = state.turnStartAt + state.bookingWindowMs;
      }
      console.log(`Turn started for ${front} on train ${trainId}. Expires at ${new Date(state.frontAdvanceAt).toISOString()}`);
    }
    return state;
  }

  // Advance queue if the current front's time is over
  advanceQueueIfNeeded(trainId) {
    const state = this.ensureQueueState(trainId);
    this.updateFrontIfNeeded(trainId);
    const now = Date.now();
    if (state.frontUser && state.frontAdvanceAt && now >= state.frontAdvanceAt) {
      const finished = state.queue.shift();
      console.log(`Advanced queue for train ${trainId}. Removed ${finished}. Remaining: ${state.queue.length}`);
      // Reset and start next
      state.frontUser = null;
      state.turnStartAt = 0;
      state.frontAdvanceAt = 0;
      this.updateFrontIfNeeded(trainId);
    }
    return state;
  }

  // Estimate wait time in seconds for a user based on queue ahead
  computeEstimatedWaitSeconds(trainId, index) {
    const state = this.ensureQueueState(trainId);
    const now = Date.now();
    if (index === 0) {
      // User is at front
      return Math.max(0, Math.ceil((state.frontAdvanceAt - now) / 1000));
    }
    if (index < 0) {
      // Not in queue: estimate as total queue time
      index = state.queue.length; // treat as end of queue
    }

    let total = 0;
    for (let i = 0; i < index; i++) {
      const entry = state.queue[i];
      const isBot = typeof entry === 'string' && entry.startsWith('bot');
      if (i === 0) {
        // Remaining time for current front
        total += Math.max(0, state.frontAdvanceAt - now) / 1000;
      } else {
        total += (isBot
          ? (state.botMinMs + state.botMaxMs) / 2000 // avg of bot time in seconds
          : state.bookingWindowMs / 1000);
      }
    }
    return Math.ceil(total);
  }

  async joinQueue(userAddress, trainId) {
    const state = this.ensureQueueState(trainId);

    // Assign server using least-connections policy (optional if full)
    const srv = this.assignServerForUser(userAddress);

    // Add the real user to the queue if not already present
    if (!state.queue.includes(userAddress)) {
      state.queue.push(userAddress);
      console.log(`User ${userAddress} joined queue for train ${trainId}. Position now ${state.queue.indexOf(userAddress) + 1}`);
    } else {
      console.log(`User ${userAddress} already in queue for train ${trainId}`);
    }

    // Ensure timers are set
    this.updateFrontIfNeeded(trainId);

    return { transactionHash: 'simulated-join-tx', serverId: srv ? srv.id : null };
  }

  async leaveQueue(userAddress, trainId) {
    const state = this.ensureQueueState(trainId);
    // Remove from queue if present
    const idx = state.queue.indexOf(userAddress);
    if (idx >= 0) {
      state.queue.splice(idx, 1);
      // If front user left, reset timers and start next
      if (idx === 0) {
        state.frontUser = null;
        state.turnStartAt = 0;
        state.frontAdvanceAt = 0;
        this.updateFrontIfNeeded(trainId);
      }
    }
    // Remove server assignment
    const srv = this.getServerForUser(userAddress);
    if (srv) {
      srv.users.delete(userAddress);
    }
    this.userToServer.delete(userAddress);
    return { success: true, removedFromQueue: idx >= 0 };
  }

  // Main status endpoint logic
  async processAndGetQueueStatus(userAddress, trainId) {
    // Ensure state and advance if needed
    const state = this.advanceQueueIfNeeded(trainId);

    const queue = state.queue;
    const index = queue.indexOf(userAddress);

    // No queue yet
    if (!queue || queue.length === 0) {
      return { peopleAhead: 0, isUserTurn: false, position: 0, totalInQueue: 0 };
    }

    const position = index >= 0 ? index + 1 : 0;
    const peopleAhead = index >= 0 ? index : queue.length; // if not found, report total ahead
    const isUserTurn = index === 0;
    const estimatedWaitSeconds = this.computeEstimatedWaitSeconds(trainId, index);
    // Slot metadata (authoritative from backend)
    const slotSize = 2000;
    const slotNumber = position > 0 ? Math.floor((position - 1) / slotSize) + 1 : 0;
    const positionInSlot = position > 0 ? ((position - 1) % slotSize) + 1 : 0;

    return {
      peopleAhead,
      isUserTurn,
      position,
      totalInQueue: queue.length,
      turnExpiresAt: isUserTurn ? state.frontAdvanceAt : null,
      estimatedWaitSeconds,
      bookingWindowMs: state.bookingWindowMs,
      turnStartAt: state.turnStartAt || null,
      slotSize,
      slotNumber,
      positionInSlot,
      canBookBySlot: slotNumber === 1,
      // Load balancer metadata
      serverId: (this.userToServer.get(userAddress) || null),
      servers: this.servers.map(s => ({ id: s.id, load: s.users.size, capacity: s.capacity }))
    };
  }

  async addTrain(trainData) {
    if (!this.bookingContract) {
      throw new Error('Booking contract not initialized');
    }
    if (!this.wallet) {
      throw new Error('Wallet not initialized. A private key is required to add a train.');
    }

    try {
      const tx = await this.bookingContract.connect(this.wallet).addTrain(
        trainData.trainNumber,
        trainData.route,
        trainData.departure,
        trainData.arrival,
        trainData.departureTime,
        trainData.arrivalTime,
        trainData.totalSeats,
        trainData.seatDistribution,
        trainData.prices
      );
      const receipt = await tx.wait();
      const trainId = receipt.events.find(e => e.event === 'TrainAdded').args.trainId;
      return {
        transactionHash: receipt.transactionHash,
        trainId: trainId.toNumber()
      };
    } catch (error) {
      console.error('Error adding train:', error);
      throw error;
    }
  }

  // Booking Management Methods
  async getTrainInfo(trainId) {
    if (!this.bookingContract) {
      throw new Error('Booking contract not initialized');
    }

    try {
      const info = await this.bookingContract.getTrainInfo(trainId);
      return {
        trainNumber: info.trainNumber,
        route: info.route,
        departure: info.departure,
        arrival: info.arrival,
        departureTime: info.departureTime.toNumber(),
        arrivalTime: info.arrivalTime.toNumber(),
        totalSeats: info.totalSeats.toNumber(),
        availableSeats: info.availableSeats.toNumber(),
        seatsByClass: info.seatsByClass,
        priceByClass: info.priceByClass
      };
    } catch (error) {
      console.error('Error getting train info:', error);
      throw error;
    }
  }

  async getAvailableSeats(trainId, seatClass) {
    if (!this.bookingContract) {
      throw new Error('Booking contract not initialized');
    }

    try {
      const available = await this.bookingContract.getAvailableSeats(trainId, seatClass);
      return available.toNumber();
    } catch (error) {
      console.error('Error getting available seats:', error);
      throw error;
    }
  }

  async getTicketInfo(ticketId) {
    if (!this.bookingContract) {
      throw new Error('Booking contract not initialized');
    }

    try {
      const ticket = await this.bookingContract.getTicketInfo(ticketId);
      return {
        ticketId: ticket.ticketId.toNumber(),
        trainId: ticket.trainId.toNumber(),
        passenger: ticket.passenger,
        seatNumber: ticket.seatNumber.toNumber(),
        class: ticket.class,
        price: ethers.utils.formatEther(ticket.price),
        bookingTime: ticket.bookingTime.toNumber(),
        status: ticket.status,
        passengerName: ticket.passengerName,
        passengerEmail: ticket.passengerEmail
      };
    } catch (error) {
      console.error('Error getting ticket info:', error);
      throw error;
    }
  }

  async getUserTickets(userAddress) {
    if (!this.bookingContract) {
      throw new Error('Booking contract not initialized');
    }

    try {
      const ticketIds = await this.bookingContract.getUserTickets(userAddress);
      return ticketIds.map(id => id.toNumber());
    } catch (error) {
      console.error('Error getting user tickets:', error);
      throw error;
    }
  }

  // Event Listeners
  setupEventListeners() {
    if (this.queueContract) {
      // Queue events
      this.queueContract.on('JoinedQueue', (user, trainId, position, timestamp) => {
        console.log(`User ${user} joined queue for train ${trainId} at position ${position}`);
        // Emit to connected clients via WebSocket
      });

      this.queueContract.on('TurnStarted', (user, trainId, position, expiry) => {
        console.log(`Turn started for user ${user}, train ${trainId}, expires at ${expiry}`);
        // Notify user via WebSocket
      });
    }

    if (this.bookingContract) {
      // Booking events
      this.bookingContract.on('TicketBooked', (ticketId, trainId, passenger, seatNumber) => {
        console.log(`Ticket ${ticketId} booked for train ${trainId} by ${passenger}`);
      });

      this.bookingContract.on('TicketCancelled', (ticketId, passenger) => {
        console.log(`Ticket ${ticketId} cancelled by ${passenger}`);
      });
    }
  }

  // Utility methods
  formatEther(value) {
    return ethers.utils.formatEther(value);
  }

  parseEther(value) {
    return ethers.utils.parseEther(value.toString());
  }

  isValidAddress(address) {
    return ethers.utils.isAddress(address);
  }
}

module.exports = new BlockchainService();
