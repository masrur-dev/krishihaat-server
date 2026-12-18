import mongoose from "mongoose";

import connectDB from "../src/config/db";
import { User } from "../src/modules/user/user.model";

const expectedUsers = [
  { email: "buyer@example.com", role: "user" },
  { email: "buyer2@example.com", role: "user" },
  { email: "farmer@example.com", role: "operator" },
  { email: "admintest@example.com", role: "user" },
  { email: "verifytest@example.com", role: "operator" },
];

const invalidEmails = [
  "invalidfarmer@example.com",
  "weakpassword@example.com",
  "invaliddistrict@example.com",
  "invalidphone@example.com",
];

const testUsers = async (): Promise<void> => {
  try {
    await connectDB();

    const users = await User.find({
      email: {
        $in: expectedUsers.map((user) => user.email),
      },
    })
      .select("name email role district farmName isVerified -_id")
      .lean();

    console.table(users);

    const duplicateCount = await User.countDocuments({
      email: "buyer2@example.com",
    });

    const invalidCount = await User.countDocuments({
      email: { $in: invalidEmails },
    });

    const validUsers = expectedUsers.every((expected) => {
      const matches = users.filter(
        (user) => user.email === expected.email
      );

      return (
        matches.length === 1 &&
        matches[0].role === expected.role &&
        matches[0].isVerified === false
      );
    });

    console.log("Retrieved users:", users.length);
    console.log("Duplicate email count:", duplicateCount);
    console.log("Invalid account count:", invalidCount);
    console.log("Role and verification check:", validUsers);

    if (
      validUsers &&
      duplicateCount === 1 &&
      invalidCount === 0
    ) {
      console.log("TEST 12 PASSED");
    } else {
      console.error("TEST 12 FAILED");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Database test failed"
    );

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

void testUsers();