import React, { useState, useEffect } from "react";
import {
  FaUsers,
  FaClock,
  FaTrain,
  FaCheckCircle,
  FaSpinner,
  FaEthereum,
  FaTicketAlt,
} from "react-icons/fa";
import toast from "react-hot-toast";
import web3Service from "../services/web3Service";

const QueueStatus = ({
  train,
  account,
  provider,
  signer,
  onBookingComplete,
}) => {
  const [queueStatus, setQueueStatus] = useState({
    position: 0,
    totalInQueue: 0,
    peopleAhead: 0,
    isUserTurn: false,
    estimatedWaitSeconds: 0,
    turnExpiresAt: null,
    bookingWindowMs: 60000, // 1 minute
    turnStartAt: null,
  });
  const [selectedClass, setSelectedClass] = useState("economy");
  const [selectedSeat, setSelectedSeat] = useState("");
  const [passengerDetails, setPassengerDetails] = useState({
    name: "",
    email: "",
  });
  const [booking, setBooking] = useState(false);
  const [inQueue, setInQueue] = useState(false);
  const [joined, setJoined] = useState(false);
  const [bookingResult, setBookingResult] = useState(null);
  // Local ticking clock for live countdowns
  const [nowTs, setNowTs] = useState(Date.now());
  // Track when the user joined to compute minute-based slot processing
  const [joinAtTs, setJoinAtTs] = useState(null);
  // Track when we entered Slot 1 to drive a 60s countdown before turn
  const [slot1StartTs, setSlot1StartTs] = useState(null);
  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Initialize Web3 service when provider is available
  useEffect(() => {
    if (provider && signer) {
      web3Service.initialize(provider, signer);
    }
  }, [provider, signer]);

  // Real queue updates using Web3
  useEffect(() => {
    if (joined && account && train.id) {
      const updateQueueStatus = async () => {
        try {
          console.log(
            "📊 Updating queue status for train:",
            train.id,
            "user:",
            account
          );
          const status = await web3Service.getQueueStatus(account, train.id);
          console.log("📈 Queue status data:", status);
          // If it's user's turn and turnStartAt is missing, set it to now
          let turnStartAt = status.turnStartAt;
          let turnExpiresAt = status.turnExpiresAt;
          if (status.isUserTurn && !turnStartAt) {
            turnStartAt = Date.now();
            turnExpiresAt = turnStartAt + (status.bookingWindowMs || 60000);
          }
          setQueueStatus((prev) => ({
            position: status.position || 1,
            totalInQueue:
              status.totalInQueue ||
              (status.peopleAhead || 0) + (status.isUserTurn ? 1 : 0),
            peopleAhead: status.peopleAhead || 0,
            isUserTurn: !!status.isUserTurn,
            estimatedWaitSeconds:
              typeof status.estimatedWaitSeconds === "number"
                ? status.estimatedWaitSeconds
                : (status.peopleAhead || 0) * 120,
            // Preserve existing seeded times if backend doesn't provide
            turnExpiresAt: turnExpiresAt || prev.turnExpiresAt || null,
            bookingWindowMs: status.bookingWindowMs || prev.bookingWindowMs || 60000,
            turnStartAt: turnStartAt || prev.turnStartAt || null,
            // passthrough backend slot/server info if present
            slotSize: status.slotSize || prev.slotSize,
            slotNumber: status.slotNumber || prev.slotNumber,
            positionInSlot: status.positionInSlot || prev.positionInSlot,
            canBookBySlot: typeof status.canBookBySlot === 'boolean' ? status.canBookBySlot : prev.canBookBySlot,
            serverId: status.serverId ?? prev.serverId ?? null,
            servers: Array.isArray(status.servers) ? status.servers : (prev.servers || []),
          }));
        } catch (error) {
          console.error("❌ Error updating queue status:", error);
          // Set fallback values on error
          setQueueStatus((prev) => ({
            ...prev,
            position: prev.position || 1,
            totalInQueue: prev.totalInQueue || 1,
            peopleAhead: prev.peopleAhead || 0,
            isUserTurn: !!prev.isUserTurn,
            estimatedWaitSeconds:
              typeof prev.estimatedWaitSeconds === "number"
                ? prev.estimatedWaitSeconds
                : 0,
            turnExpiresAt: prev.turnExpiresAt || null,
            bookingWindowMs: prev.bookingWindowMs || 60000,
            turnStartAt: prev.turnStartAt || null,
          }));
        }
      };

      // Update immediately
      updateQueueStatus();

      // Update every 5 seconds for more responsive UI
      const interval = setInterval(updateQueueStatus, 5000);
      return () => clearInterval(interval);
    }
  }, [joined, account, train.id]);

  const joinQueue = async () => {
    if (!account || !train.id) {
      toast.error("Wallet not connected or train not selected");
      return;
    }

    setInQueue(true);
    try {
      // Use backend simulation to drive UI
      await web3Service.joinQueue(train.id);

      // Try to advance the turn for this user immediately after joining
      await web3Service.ensureOnchainTurn(train.id);

      // Fetch status after joining (single call)
      const status = await web3Service.getQueueStatus(account, train.id);
      setQueueStatus((prev) => ({
        position: status.position || 1,
        totalInQueue:
          status.totalInQueue ||
          (status.peopleAhead || 0) + (status.isUserTurn ? 1 : 0),
        peopleAhead: status.peopleAhead || 0,
        isUserTurn: !!status.isUserTurn,
        estimatedWaitSeconds:
          typeof status.estimatedWaitSeconds === "number"
            ? status.estimatedWaitSeconds
            : (status.peopleAhead || 0) * 120,
        turnExpiresAt: status.turnExpiresAt || prev.turnExpiresAt || null,
        bookingWindowMs: status.bookingWindowMs || prev.bookingWindowMs || 60000,
        turnStartAt: status.turnStartAt || prev.turnStartAt || null,
        slotSize: status.slotSize || prev.slotSize,
        slotNumber: status.slotNumber || prev.slotNumber,
        positionInSlot: status.positionInSlot || prev.positionInSlot,
        canBookBySlot: typeof status.canBookBySlot === 'boolean' ? status.canBookBySlot : prev.canBookBySlot,
        serverId: status.serverId ?? prev.serverId ?? null,
        servers: Array.isArray(status.servers) ? status.servers : (prev.servers || []),
      }));

      setJoined(true);
      setJoinAtTs(Date.now());
      toast.success(`Joined queue at position ${status.position || 1}!`);
    } catch (error) {
      console.error("Error joining queue:", error);

      // Handle specific error types
      if (error.code === 4001) {
        toast.error("Transaction rejected by user");
      } else {
        toast.error(
          "Failed to join queue: " + (error.message || "Unknown error")
        );
      }
    } finally {
      setInQueue(false);
    }
  };

  const bookTicket = async () => {
    if (!passengerDetails.name || !passengerDetails.email || !selectedSeat) {
      toast.error("Please fill all required fields");
      return;
    }

    if (!account || !train.id) {
      toast.error("Wallet not connected or train not selected");
      return;
    }

    setBooking(true);
    try {
      // Get the price for display and confirmation
      const priceETH = await web3Service.getSeatPrice(train.id, selectedClass);

      // Show confirmation with amount
      const confirmed = window.confirm(
        `Confirm booking:\n\n` +
          `Passenger: ${passengerDetails.name}\n` +
          `Train: ${train.trainNumber}\n` +
          `Seat: ${selectedSeat} (${selectedClass})\n` +
          `Amount: ${priceETH} ETH\n\n` +
          `MetaMask will prompt you to confirm this transaction.`
      );

      if (!confirmed) {
        return;
      }

      toast.loading("Processing booking transaction...", {
        id: "booking-toast",
      });

      // Ensure it is your on-chain turn before attempting to book
      const hasTurn = await web3Service.ensureOnchainTurn(train.id);
      if (!hasTurn) {
        throw new Error(
          "Not your turn on-chain yet. Please wait a moment and try again."
        );
      }

      // Add timeout to prevent infinite loading
      const bookingPromise = web3Service.bookTicket(
        train.id,
        parseInt(selectedSeat),
        selectedClass,
        passengerDetails.name,
        passengerDetails.email
      );

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error("Transaction timeout after 5 minutes")),
          300000
        )
      );

      const result = await Promise.race([bookingPromise, timeoutPromise]);

      // Store booking result with PNR
      setBookingResult({
        ...result,
        passengerName: passengerDetails.name,
        passengerEmail: passengerDetails.email,
        seatNumber: selectedSeat,
        seatClass: selectedClass,
        price: priceETH,
      });

      // Persist a lightweight ticket to localStorage so it appears in My Bookings
      try {
        const localKey = "railway_recent_bookings";
        const existing = JSON.parse(localStorage.getItem(localKey) || "[]");
        const localTicket = {
          id: result.ticketId || Date.now(),
          ticketId: `TKT${String(result.ticketId || 0).padStart(3, "0")}`,
          pnr: result.pnr,
          nftId: result.ticketId || null,
          trainNumber: train.trainNumber,
          trainName: train.name,
          route: train.route,
          departure: train.departure,
          arrival: train.arrival,
          departureTime: train.departureTime,
          arrivalTime: train.arrivalTime,
          seatNumber: `${selectedSeat}`,
          class: selectedClass,
          price: priceETH,
          passengerName: passengerDetails.name,
          passengerEmail: passengerDetails.email,
          bookingTime: Date.now(),
          status: "active",
        };
        const updated = [localTicket, ...existing].slice(0, 5);
        localStorage.setItem(localKey, JSON.stringify(updated));
        console.log("💾 Saved booking locally for dashboard:", localTicket);
      } catch (lsErr) {
        console.warn("Could not save booking locally:", lsErr);
      }

      toast.success(
        `🎉 Ticket booked successfully!\n` +
          `PNR: ${result.pnr}\n` +
          `Transaction: ${result.transactionHash}`,
        { id: "booking-toast", duration: 8000 }
      );

      if (onBookingComplete) {
        onBookingComplete(result);
      }
    } catch (error) {
      console.error("Error booking ticket:", error);

      // Handle specific error types
      if (error.code === 4001) {
        toast.error("Transaction rejected by user", { id: "booking-toast" });
      } else if (error.message?.includes("insufficient funds")) {
        toast.error("Insufficient ETH balance for this transaction", {
          id: "booking-toast",
        });
      } else if (error.message?.includes("Not your turn")) {
        toast.error("It's not your turn to book yet. Please wait.", {
          id: "booking-toast",
        });
      } else {
        toast.error(
          "Failed to book ticket: " + (error.message || "Unknown error"),
          { id: "booking-toast" }
        );
      }
    } finally {
      setBooking(false);
    }
  };

  const formatSeconds = (totalSec) => {
    const s = Math.max(0, Math.floor(totalSec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}h ${m}m ${sec}s`;
    if (m > 0) return `${m}m ${sec}s`;
    return `${sec}s`;
  };

  const getClassPrice = (className) => {
    return train.classes[className]?.price || "0";
  };

  const getAvailableSeats = (className) => {
    return train.classes[className]?.available || 0;
  };

  const generateSeatOptions = (className) => {
    const available = getAvailableSeats(className);
    return Array.from({ length: Math.min(available, 10) }, (_, i) => i + 1);
  };

  // Compute dynamic slot decay: every minute the slot number decreases by 1 (processed)
  const SLOT_SIZE = queueStatus.slotSize || 2000;
  const position = Math.max(1, queueStatus.position || 1);
  const initialSlotNumber = Math.floor((position - 1) / SLOT_SIZE) + 1;
  const positionInSlot = ((position - 1) % SLOT_SIZE) + 1;
  const minutesSinceJoin = joinAtTs ? Math.floor((nowTs - joinAtTs) / 60000) : 0;
  const effectiveSlotNumber = Math.max(1, initialSlotNumber - minutesSinceJoin);

  // Allow booking for anyone in Slot 1, or if backend marks user's turn
  const canBook = !!(queueStatus.isUserTurn || effectiveSlotNumber === 1);

  // Determine seconds to display (estimated wait or remaining turn time)
  const getDisplaySeconds = () => {
    if (canBook) {
      // If it's actually user's turn, use booking window countdown
      if (queueStatus.isUserTurn) {
        const left = Math.ceil(
          ((queueStatus.turnExpiresAt || nowTs + (queueStatus.bookingWindowMs || 60000)) -
            nowTs) /
            1000
        );
        return isNaN(left) ? 60 : Math.max(0, left);
      }
      // In Slot 1 but not user's turn: show slot-1 local 60s countdown
      const start = slot1StartTs || nowTs;
      const remaining = 60 - Math.floor((nowTs - start) / 1000);
      return Math.max(0, remaining);
    }
    // For slots >= 2, show countdown to next slot change (per-second ticking)
    if (joinAtTs && effectiveSlotNumber > 1) {
      const elapsedMs = Math.max(0, nowTs - joinAtTs);
      const msIntoMinute = elapsedMs % 60000;
      const msToNextMinute = 60000 - msIntoMinute;
      return Math.ceil(msToNextMinute / 1000);
    }
    // Slot 1 but not yet user's turn: fixed 1 minute window with ticking countdown
    if (effectiveSlotNumber === 1) {
      const start = slot1StartTs || nowTs; // seed to now if not set yet
      const remaining = 60 - Math.floor((nowTs - start) / 1000);
      return Math.max(0, remaining);
    }
    return 0;
  };

  const getTurnProgress = () => {
    if (!canBook || !queueStatus.bookingWindowMs) return 0;
    // Fallback: if turnStartAt is missing, use nowTs - bookingWindowMs
    const startAt =
      queueStatus.turnStartAt ||
      nowTs - (queueStatus.bookingWindowMs - getDisplaySeconds() * 1000);
    const elapsed = Math.max(0, nowTs - startAt);
    const pct = elapsed / queueStatus.bookingWindowMs;
    return Math.max(0, Math.min(1, pct));
  };

  // Remaining progress (1.0 at start, 0.0 at end)
  const getTurnRemainingProgress = () => {
    if (!canBook || !queueStatus.bookingWindowMs) return 0;
    const remainingSec = getDisplaySeconds();
    const remainingMs = Math.max(0, remainingSec * 1000);
    const pct = remainingMs / queueStatus.bookingWindowMs;
    return Math.max(0, Math.min(1, pct));
  };

  const isTurnActive = () => {
    if (!canBook) return false;
    // If backend hasn't provided turnExpiresAt yet, allow booking (frontend will still validate on-chain)
    if (!queueStatus.turnExpiresAt) return true;
    return getDisplaySeconds() > 0;
  };

  // Ensure a ticking local turn window when booking is allowed but backend didn't provide one
  const [seededTurn, setSeededTurn] = useState(false);
  useEffect(() => {
    if (canBook) {
      if (!queueStatus.turnStartAt && !queueStatus.turnExpiresAt && !seededTurn) {
        const start = Date.now();
        setQueueStatus((prev) => ({
          ...prev,
          turnStartAt: start,
          turnExpiresAt: start + (prev.bookingWindowMs || 60000),
        }));
        setSeededTurn(true);
      }
    } else {
      // reset flag when leaving booking state
      if (seededTurn) setSeededTurn(false);
    }
    // deliberately exclude nowTs to avoid re-seeding each tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canBook, queueStatus.turnStartAt, queueStatus.turnExpiresAt, seededTurn]);

  // When entering Slot 1 before turn, start a local 60s pre-turn countdown once
  useEffect(() => {
    if (joined && effectiveSlotNumber === 1 && !queueStatus.isUserTurn) {
      if (!slot1StartTs) {
        setSlot1StartTs(nowTs);
      }
    } else {
      if (slot1StartTs) setSlot1StartTs(null);
    }
  }, [joined, effectiveSlotNumber, queueStatus.isUserTurn, nowTs, slot1StartTs]);

  if (!joined) {
    return (
      <div className="space-y-6">
        {/* Train Details */}
        <div className="card">
          <h2 className="text-2xl font-bold text-gray-800 mb-4 flex items-center">
            <FaTrain className="mr-3 text-blue-600" />
            {train.trainNumber} - {train.name}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-gray-800 mb-2">
                Route Information
              </h3>
              <p className="text-gray-600">{train.route}</p>
              <p className="text-sm text-gray-500 mt-1">
                {train.departure} → {train.arrival}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-gray-800 mb-2">
                Journey Details
              </h3>
              <p className="text-gray-600">
                Departure: {new Date(train.departureTime).toLocaleString()}
              </p>
              <p className="text-gray-600">
                Arrival: {new Date(train.arrivalTime).toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* Join Queue */}
        <div className="card text-center">
          <h3 className="text-xl font-bold text-gray-800 mb-4">
            Ready to Book?
          </h3>
          <p className="text-gray-600 mb-6">
            Join the booking queue for this train. You&apos;ll be notified when
            it&apos;s your turn to book.
          </p>

          <button
            onClick={joinQueue}
            disabled={inQueue || !account}
            className="btn btn-primary flex items-center justify-center space-x-2 mx-auto"
          >
            {inQueue ? (
              <>
                <div className="spinner"></div>
                <span>Joining Queue...</span>
              </>
            ) : (
              <>
                <FaUsers />
                <span>Join Queue</span>
              </>
            )}
          </button>

          {!account && (
            <p className="text-sm text-red-600 mt-2">
              Please connect your wallet to join the queue
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Queue Status */}
      <div className="card">
        <h2 className="text-2xl font-bold text-gray-800 mb-4 flex items-center">
          <FaUsers className="mr-3 text-blue-600" />
          Queue Status {queueStatus.serverId ? `(Server ${queueStatus.serverId})` : ''}
        </h2>

        {(() => {
          const slotNumber = effectiveSlotNumber;
          return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="text-center">
                <div className="text-3xl font-bold text-purple-600 mb-2">Slot {slotNumber}</div>
                <p className="text-gray-600">Each slot has {SLOT_SIZE} users</p>
              </div>

              <div className="text-center">
                <div className="text-3xl font-bold text-indigo-600 mb-2">{positionInSlot} / {SLOT_SIZE}</div>
                <p className="text-gray-600">Position in Slot</p>
              </div>

              <div className="text-center">
                <div className="text-3xl font-bold text-green-600 mb-2">{formatSeconds(getDisplaySeconds())}</div>
                <p className="text-gray-600">{canBook ? "Time Left" : "Estimated Wait"}</p>
              </div>
            </div>
          );
        })()}
        

        {canBook ? (
          <div className="mt-6 p-4 bg-green-100 border border-green-300 rounded-lg">
            <div className="flex items-center space-x-2">
              <FaCheckCircle className="text-green-600" />
              <p className="text-green-800 font-medium">
                It&apos;s your turn! Complete your booking within{" "}
                {formatSeconds(getDisplaySeconds())}.
              </p>
            </div>
            {/* Progress Bar */}
            <div className="mt-3 h-2 w-full bg-green-200 rounded">
              <div
                className="h-2 bg-green-600 rounded"
                style={{
                  width: `${Math.round(getTurnRemainingProgress() * 100)}%`,
                  transition: "width 0.5s linear",
                }}
              />
            </div>
          </div>
        ) : (
          <div className="mt-6 p-4 bg-blue-100 border border-blue-300 rounded-lg">
            <div className="flex items-center space-x-2">
              <FaSpinner className="text-blue-600 pulse" />
              <p className="text-blue-800">
                Please wait for your turn. You&apos;ll be notified when you can
                book.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Booking Form (only when it's user's turn) */}
      {canBook && (
        <div className="card">
          <h3 className="text-xl font-bold text-gray-800 mb-4">
            Book Your Ticket
          </h3>

          <div className="space-y-4">
            {/* Class Selection */}
            <div>
              <label className="label">Select Class</label>
              <select
                className="input"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
              >
                {Object.entries(train.classes).map(([className, classInfo]) => (
                  <option
                    key={className}
                    value={className}
                    disabled={classInfo.available === 0}
                  >
                    {className.charAt(0).toUpperCase() + className.slice(1)} -
                    {classInfo.price} ETH ({classInfo.available} available)
                  </option>
                ))}
              </select>
            </div>

            {/* Seat Selection */}
            <div>
              <label className="label">Select Seat</label>
              <select
                className="input"
                value={selectedSeat}
                onChange={(e) => setSelectedSeat(e.target.value)}
                required
              >
                <option value="">Choose a seat...</option>
                {generateSeatOptions(selectedClass).map((seatNum) => (
                  <option key={seatNum} value={seatNum}>
                    Seat {seatNum}
                  </option>
                ))}
              </select>
            </div>

            {/* Passenger Details */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="label">Passenger Name</label>
                <input
                  type="text"
                  className="input"
                  value={passengerDetails.name}
                  onChange={(e) =>
                    setPassengerDetails({
                      ...passengerDetails,
                      name: e.target.value,
                    })
                  }
                  placeholder="Full name as per ID"
                  required
                />
              </div>

              <div>
                <label className="label">Email Address</label>
                <input
                  type="email"
                  className="input"
                  value={passengerDetails.email}
                  onChange={(e) =>
                    setPassengerDetails({
                      ...passengerDetails,
                      email: e.target.value,
                    })
                  }
                  placeholder="your@email.com"
                  required
                />
              </div>
            </div>

            {/* Price Summary */}
            <div className="bg-gray-50 p-4 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="font-medium">Total Price:</span>
                <div className="flex items-center space-x-1">
                  <FaEthereum className="text-blue-500" />
                  <span className="text-xl font-bold">
                    {getClassPrice(selectedClass)} ETH
                  </span>
                </div>
              </div>
            </div>

            {/* Book Button */}
            <button
              onClick={bookTicket}
              disabled={booking || !isTurnActive()}
              className={`w-full btn btn-primary flex items-center justify-center space-x-2 ${
                !isTurnActive() ? "opacity-60 cursor-not-allowed" : ""
              }`}
            >
              {booking ? (
                <>
                  <div className="spinner"></div>
                  <span>Booking...</span>
                </>
              ) : (
                <>
                  <FaCheckCircle />
                  <span>Book Ticket</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Booking Success Modal */}
      {bookingResult && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg max-w-lg w-full max-h-96 overflow-y-auto">
            <div className="p-6">
              <div className="text-center mb-6">
                <FaCheckCircle className="text-6xl text-green-500 mx-auto mb-4" />
                <h3 className="text-2xl font-bold text-gray-800 mb-2">
                  Booking Successful!
                </h3>
                <p className="text-gray-600">
                  Your NFT ticket has been minted and added to your wallet.
                </p>
              </div>

              <div className="space-y-4 text-sm bg-gray-50 p-4 rounded-lg">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-medium text-gray-700">PNR Number</p>
                    <p className="text-lg font-bold text-blue-600">
                      {bookingResult.pnr}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-700">Ticket NFT ID</p>
                    <p className="text-lg font-bold text-purple-600">
                      #{bookingResult.ticketId}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="font-medium text-gray-700">Passenger Details</p>
                  <p className="text-gray-600">{bookingResult.passengerName}</p>
                  <p className="text-gray-500 text-xs">
                    {bookingResult.passengerEmail}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-medium text-gray-700">Seat & Class</p>
                    <p className="text-gray-600">
                      {bookingResult.seatNumber} -{" "}
                      {bookingResult.seatClass.charAt(0).toUpperCase() +
                        bookingResult.seatClass.slice(1)}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-700">Amount Paid</p>
                    <div className="flex items-center space-x-1">
                      <FaEthereum className="text-blue-500 text-xs" />
                      <span className="text-gray-600 font-bold">
                        {bookingResult.price} ETH
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <p className="font-medium text-gray-700">Transaction Hash</p>
                  <p className="text-xs text-gray-500 break-all">
                    {bookingResult.transactionHash}
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="flex items-center space-x-2">
                    <FaTicketAlt className="text-blue-500" />
                    <p className="text-blue-800 text-sm font-medium">
                      Your NFT ticket is now in your MetaMask wallet!
                    </p>
                  </div>
                  <p className="text-blue-600 text-xs mt-1">
                    You can view it in the NFT section of your wallet or on
                    OpenSea.
                  </p>
                </div>

                <button
                  onClick={() => {
                    setBookingResult(null);
                    if (onBookingComplete) {
                      onBookingComplete();
                    }
                  }}
                  className="w-full btn btn-primary"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QueueStatus;
