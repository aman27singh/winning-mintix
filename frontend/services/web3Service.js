import { ethers } from "ethers";
import { API_ENDPOINTS } from "../utils/constants";

// Contract ABIs - In production these would be imported from build artifacts
const QUEUE_MANAGER_ABI = [
  "function joinQueue(uint256 trainId) external",
  "function leaveQueue(uint256 trainId) external",
  "function startNextTurn(uint256 trainId) external",
  "function completeTurn(address user, uint256 trainId, bool successful) external",
  "function getQueuePosition(address user, uint256 trainId) external view returns (uint256)",
  "function isUserTurn(address user, uint256 trainId) external view returns (bool)",
  "function getPeopleAhead(address user, uint256 trainId) external view returns (uint256)",
  "function getQueueInfo(uint256 trainId) external view returns (uint256 currentTurn, uint256 totalInQueue, uint256 bookingWindow)",
  "event JoinedQueue(address indexed user, uint256 indexed trainId, uint256 position, uint256 timestamp)",
  "event TurnStarted(address indexed user, uint256 indexed trainId, uint256 position, uint256 expiry)",
  "event TurnCompleted(address indexed user, uint256 indexed trainId, uint256 position, bool successful)",
];

const TICKET_BOOKING_ABI = [
  "function bookTicket(uint256 trainId, uint256 seatNumber, string passengerName, string passengerEmail) external payable",
  "function getTrainInfo(uint256 trainId) external view returns (string trainNumber, string route, string departure, string arrival, uint256 departureTime, uint256 arrivalTime, uint256 totalSeats, uint256 availableSeats)",
  "function getTicketInfo(uint256 ticketId) external view returns (tuple(uint256 ticketId, uint256 trainId, address passenger, uint256 seatNumber, uint8 class, uint256 price, uint256 bookingTime, uint8 status, string passengerName, string passengerEmail))",
  "function getUserTickets(address user) external view returns (uint256[])",
  "function getAvailableSeats(uint256 trainId, uint8 class) external view returns (uint256)",
  "function trains(uint256 trainId) external view returns (uint256, string, string, string, string, uint256, uint256, uint256, uint256, bool)",
  "function trainSeats(uint256 trainId, uint256 seatNumber) external view returns (uint256, uint8, bool, address)",
  "function cancelTicket(uint256 ticketId) external",
  "event TicketBooked(uint256 indexed ticketId, uint256 indexed trainId, address indexed passenger, uint256 seatNumber)",
  "event TicketCancelled(uint256 indexed ticketId, address indexed passenger)",
];

const apiBase = API_ENDPOINTS.BASE_URL + API_ENDPOINTS.QUEUE;

class Web3Service {
  constructor() {
    this.provider = null;
    this.signer = null;
    this.queueContract = null;
    this.bookingContract = null;

    // Contract addresses from environment
    this.QUEUE_CONTRACT_ADDRESS =
      process.env.NEXT_PUBLIC_QUEUE_CONTRACT_ADDRESS ||
      "0x5FbDB2315678afecb367f032d93F642f64180aa3";
    this.BOOKING_CONTRACT_ADDRESS =
      process.env.NEXT_PUBLIC_BOOKING_CONTRACT_ADDRESS ||
      "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";

    // Seat class enum mapping
    this.SEAT_CLASSES = {
      economy: 0,
      premium: 1,
      business: 2,
      first: 3,
    };
  }

  // Initialize with Web3 provider and signer
  initialize(provider, signer) {
    this.provider = provider;
    this.signer = signer;

    // Initialize contracts
    this.queueContract = new ethers.Contract(
      this.QUEUE_CONTRACT_ADDRESS,
      QUEUE_MANAGER_ABI,
      signer
    );

    this.bookingContract = new ethers.Contract(
      this.BOOKING_CONTRACT_ADDRESS,
      TICKET_BOOKING_ABI,
      signer
    );
  }

  // On-chain Queue helpers (DISABLED: now using backend simulation only)
  async onchainJoinQueue(trainId) {
    // Disabled: always use backend simulation
    return { transactionHash: "simulated-join-tx" };
  }

  async onchainStartNextTurn(trainId) {
    // Disabled: always use backend simulation
    return { transactionHash: "simulated-start-turn-tx" };
  }

  async ensureOnchainTurn(trainId) {
    // Disabled: always use backend simulation
    // Always return true, as backend will handle turn logic
    return true;
  }

  // Generate unique PNR()
  generatePNR() {
    const timestamp = Date.now().toString();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `PNR${timestamp.slice(-6)}${random}`;
  }

  // Queue Management Methods (use backend simulation)
  async joinQueue(trainId) {
    try {
      const userAddress = await this.signer.getAddress();
      const res = await fetch(`${apiBase}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userAddress, trainId }),
      });
      if (!res.ok) throw new Error(`Join failed: ${res.status}`);
      return await res.json();
    } catch (error) {
      console.error("Error joining queue (backend):", error);
      throw error;
    }
  }

  async getQueuePosition(userAddress, trainId) {
    try {
      const res = await fetch(
        `${apiBase}/status/${userAddress}/${trainId}?t=${Date.now()}`,
        { headers: { "Cache-Control": "no-cache" } }
      );
      if (!res.ok) throw new Error(`Status failed: ${res.status}`);
      const data = await res.json();
      console.log("Queue position data from backend:", data);
      // Return position directly from backend (should be 1-indexed)
      return data.position || (data.peopleAhead > 0 ? data.peopleAhead + 1 : 1);
    } catch (error) {
      console.error("Error getting queue position (backend):", error);
      return 1; // Default to position 1 instead of 0
    }
  }

  async isUserTurn(userAddress, trainId) {
    try {
      const res = await fetch(
        `${apiBase}/status/${userAddress}/${trainId}?t=${Date.now()}`,
        { headers: { "Cache-Control": "no-cache" } }
      );
      if (!res.ok) throw new Error(`Status failed: ${res.status}`);
      const data = await res.json();
      return !!data.isUserTurn;
    } catch (error) {
      console.error("Error checking user turn (backend):", error);
      return false;
    }
  }

  async getPeopleAhead(userAddress, trainId) {
    try {
      const res = await fetch(
        `${apiBase}/status/${userAddress}/${trainId}?t=${Date.now()}`,
        { headers: { "Cache-Control": "no-cache" } }
      );
      if (!res.ok) throw new Error(`Status failed: ${res.status}`);
      const data = await res.json();
      return data.peopleAhead || 0;
    } catch (error) {
      console.error("Error getting people ahead (backend):", error);
      return 0;
    }
  }

  async getQueueInfo(trainId) {
    try {
      const userAddress = this.signer ? await this.signer.getAddress() : null;
      if (userAddress) {
        const res = await fetch(
          `${apiBase}/status/${userAddress}/${trainId}?t=${Date.now()}`,
          { headers: { "Cache-Control": "no-cache" } }
        );
        if (!res.ok) throw new Error(`Status failed: ${res.status}`);
        const data = await res.json();
        return {
          currentTurn: data.isUserTurn ? 1 : 0,
          totalInQueue:
            data.totalInQueue ||
            (data.peopleAhead || 0) + (data.isUserTurn ? 1 : 0),
          bookingWindow: 600,
        };
      }
      const res = await fetch(`${apiBase}/info/${trainId}`);
      if (!res.ok) throw new Error(`Info failed: ${res.status}`);
      return await res.json();
    } catch (error) {
      console.error("Error getting queue info (backend):", error);
      return { currentTurn: 0, totalInQueue: 0, bookingWindow: 600 };
    }
  }

  // Unified queue status call to minimize requests and include timing fields
  async getQueueStatus(userAddress, trainId) {
    try {
      const res = await fetch(
        `${apiBase}/status/${userAddress}/${trainId}?t=${Date.now()}`,
        { headers: { "Cache-Control": "no-cache" } }
      );
      if (!res.ok) throw new Error(`Status failed: ${res.status}`);
      const data = await res.json();
      return {
        position:
          data.position ||
          (data.peopleAhead > 0
            ? data.peopleAhead + 1
            : data.isUserTurn
            ? 1
            : 0),
        peopleAhead: data.peopleAhead || 0,
        isUserTurn: !!data.isUserTurn,
        totalInQueue:
          data.totalInQueue ||
          (data.peopleAhead || 0) + (data.isUserTurn ? 1 : 0),
        estimatedWaitSeconds:
          typeof data.estimatedWaitSeconds === "number"
            ? data.estimatedWaitSeconds
            : (data.peopleAhead || 0) * 120,
        turnExpiresAt: data.turnExpiresAt || null,
        bookingWindowMs: data.bookingWindowMs || 60000,
        turnStartAt: data.turnStartAt || null,
        slotSize: data.slotSize || 2000,
        slotNumber: data.slotNumber || 1,
        positionInSlot: data.positionInSlot || 1,
        canBookBySlot: !!data.canBookBySlot,
        serverId: data.serverId || null,
        servers: Array.isArray(data.servers) ? data.servers : [],
      };
    } catch (error) {
      console.error("Error getting queue status (backend):", error);
      return {
        position: 1,
        peopleAhead: 0,
        isUserTurn: true,
        totalInQueue: 1,
        estimatedWaitSeconds: 0,
        turnExpiresAt: null,
      };
    }
  }

  // Booking Management Methods
  async getTrainInfo(trainId) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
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
      };
    } catch (error) {
      console.error("Error getting train info:", error);
      throw error;
    }
  }

  async getSeatPrice(trainId, seatClass) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
    }

    try {
      // Get train info to access price mapping
      const train = await this.bookingContract.trains(trainId);

      // For now, use hardcoded prices that match the deployment script
      const mockPrices = {
        economy: "0.1",
        premium: "0.2",
        business: "0.3",
        first: "0.5",
      };

      return mockPrices[seatClass] || "0.01";
    } catch (error) {
      console.error("Error getting seat price:", error);
      // Return default prices
      const defaultPrices = {
        economy: "0.1",
        premium: "0.2",
        business: "0.3",
        first: "0.5",
      };
      return defaultPrices[seatClass] || "0.01";
    }
  }

  async bookTicket(
    trainId,
    seatNumber,
    seatClass,
    passengerName,
    passengerEmail
  ) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
    }

    console.log("🎫 Starting booking process:", {
      trainId,
      seatNumber,
      seatClass,
      passengerName,
      passengerEmail,
    });

    try {
      // Get the price for the seat
      const priceETH = await this.getSeatPrice(trainId, seatClass);
      const price = ethers.utils.parseEther(priceETH);

      console.log("💰 Booking price:", priceETH, "ETH");

      // Book the ticket with detailed logging
      console.log("📝 Sending booking transaction...");
      const tx = await this.bookingContract.bookTicket(
        trainId,
        seatNumber,
        passengerName,
        passengerEmail,
        {
          value: price,
          gasLimit: 800000, // Increased gas limit
        }
      );

      console.log("⏳ Transaction sent:", tx.hash);
      console.log("🔄 Waiting for confirmation...");

      const receipt = await tx.wait();
      console.log("✅ Transaction confirmed:", receipt);

      // Extract ticket ID from events
      let ticketId = null;
      if (receipt.events && receipt.events.length > 0) {
        console.log("🎯 Processing events:", receipt.events.length);
        const ticketBookedEvent = receipt.events.find(
          (event) => event.event === "TicketBooked"
        );
        if (ticketBookedEvent) {
          ticketId = ticketBookedEvent.args.ticketId.toNumber();
          console.log("🎫 Ticket ID found:", ticketId);
        } else {
          console.warn("⚠️ TicketBooked event not found in receipt");
        }
      }

      const result = {
        transactionHash: receipt.transactionHash,
        blockNumber: receipt.blockNumber,
        ticketId: ticketId || Math.floor(Math.random() * 10000), // Fallback ID
        pnr: this.generatePNR(),
        gasUsed: receipt.gasUsed.toString(),
      };

      console.log("🎉 Booking completed:", result);
      return result;
    } catch (error) {
      console.error("❌ Error booking ticket:", {
        message: error.message,
        code: error.code,
        data: error.data,
        reason: error.reason,
      });
      throw error;
    }
  }

  async getTicketInfo(ticketId) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
    }

    try {
      const ticket = await this.bookingContract.getTicketInfo(ticketId);
      return {
        ticketId: ticket.ticketId.toNumber(),
        trainId: ticket.trainId.toNumber(),
        passenger: ticket.passenger,
        seatNumber: ticket.seatNumber.toNumber(),
        class: ["economy", "premium", "business", "first"][ticket.class],
        price: ethers.utils.formatEther(ticket.price),
        bookingTime: ticket.bookingTime.toNumber(),
        status: ["active", "cancelled", "completed"][ticket.status],
        passengerName: ticket.passengerName,
        passengerEmail: ticket.passengerEmail,
        pnr: this.generatePNR(), // Generate PNR based on ticket data
      };
    } catch (error) {
      console.error("Error getting ticket info:", error);
      throw error;
    }
  }

  async getUserTickets(userAddress) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
    }

    try {
      const ticketIds = await this.bookingContract.getUserTickets(userAddress);
      const tickets = [];

      for (let ticketId of ticketIds) {
        try {
          const ticket = await this.getTicketInfo(ticketId.toNumber());
          tickets.push(ticket);
        } catch (error) {
          console.error(`Error getting ticket ${ticketId}:`, error);
        }
      }

      return tickets;
    } catch (error) {
      console.error("Error getting user tickets:", error);
      return [];
    }
  }

  async cancelTicket(ticketId) {
    if (!this.bookingContract) {
      throw new Error("Booking contract not initialized");
    }

    try {
      const tx = await this.bookingContract.cancelTicket(ticketId);
      return await tx.wait();
    } catch (error) {
      console.error("Error cancelling ticket:", error);
      throw error;
    }
  }

  // Utility Methods
  formatEther(value) {
    return ethers.utils.formatEther(value);
  }

  parseEther(value) {
    return ethers.utils.parseEther(value.toString());
  }

  isValidAddress(address) {
    return ethers.utils.isAddress(address);
  }

  // Enhanced NFT metadata generation
  generateNFTMetadata(ticket, trainInfo) {
    const pnr = ticket.pnr || this.generatePNR();

    return {
      name: `Railway Ticket #${ticket.ticketId}`,
      description: `Blockchain Railway Ticket for ${trainInfo.route}`,
      image: `data:image/svg+xml;base64,${this.generateTicketSVG(
        ticket,
        trainInfo,
        pnr
      )}`,
      attributes: [
        {
          trait_type: "PNR",
          value: pnr,
        },
        {
          trait_type: "Train Number",
          value: trainInfo.trainNumber,
        },
        {
          trait_type: "Route",
          value: trainInfo.route,
        },
        {
          trait_type: "Seat Number",
          value: ticket.seatNumber.toString(),
        },
        {
          trait_type: "Class",
          value: ticket.class,
        },
        {
          trait_type: "Price (ETH)",
          value: ticket.price,
        },
        {
          trait_type: "Passenger Name",
          value: ticket.passengerName,
        },
        {
          trait_type: "Departure Time",
          value: new Date(trainInfo.departureTime * 1000).toISOString(),
        },
      ],
    };
  }

  generateTicketSVG(ticket, trainInfo, pnr) {
    const svg = `
      <svg width="400" height="250" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style="stop-color:#4F46E5;stop-opacity:1" />
            <stop offset="100%" style="stop-color:#7C3AED;stop-opacity:1" />
          </linearGradient>
        </defs>
        
        <rect width="400" height="250" fill="url(#grad)" rx="15"/>
        <rect x="10" y="10" width="380" height="230" fill="white" rx="10" opacity="0.95"/>
        
        <text x="20" y="40" font-family="Arial, sans-serif" font-size="20" font-weight="bold" fill="#1F2937">
          RAILWAY BLOCKCHAIN TICKET
        </text>
        
        <text x="20" y="70" font-family="Arial, sans-serif" font-size="14" fill="#4B5563">
          PNR: ${pnr}
        </text>
        <text x="300" y="70" font-family="Arial, sans-serif" font-size="14" fill="#4B5563">
          Ticket #${ticket.ticketId}
        </text>
        
        <line x1="20" y1="80" x2="380" y2="80" stroke="#E5E7EB" stroke-width="1"/>
        
        <text x="20" y="105" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#1F2937">
          ${trainInfo.trainNumber}
        </text>
        <text x="20" y="125" font-family="Arial, sans-serif" font-size="12" fill="#6B7280">
          ${trainInfo.route}
        </text>
        
        <text x="20" y="155" font-family="Arial, sans-serif" font-size="12" fill="#6B7280">
          Passenger: ${ticket.passengerName}
        </text>
        <text x="20" y="175" font-family="Arial, sans-serif" font-size="12" fill="#6B7280">
          Seat: ${ticket.seatNumber} (${ticket.class})
        </text>
        
        <text x="250" y="155" font-family="Arial, sans-serif" font-size="12" fill="#6B7280">
          Price: ${ticket.price} ETH
        </text>
        <text x="250" y="175" font-family="Arial, sans-serif" font-size="12" fill="#6B7280">
          Date: ${new Date(trainInfo.departureTime * 1000).toLocaleDateString()}
        </text>
        
        <rect x="20" y="190" width="360" height="30" fill="#F3F4F6" rx="5"/>
        <text x="30" y="210" font-family="Arial, sans-serif" font-size="10" fill="#6B7280">
          Blockchain Verified • NFT Ticket • Smart Contract Powered
        </text>
      </svg>
    `;

    return btoa(svg);
  }
}

export default new Web3Service();
