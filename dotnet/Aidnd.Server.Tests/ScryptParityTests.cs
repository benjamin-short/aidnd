using Aidnd.Server;

namespace Aidnd.Server.Tests;

/// <summary>
/// Cross-runtime scrypt parity: these vectors were produced by Node's
/// crypto.scryptSync(password, salt, 64) (N=16384, r=8, p=1 defaults). The C#
/// server must read user files written by the Node server, so the hashes are
/// byte-identical.
/// </summary>
public class ScryptParityTests
{
    public static TheoryData<string, string, string> Vectors()
    {
        var data = new TheoryData<string, string, string>();
        data.Add("hunter2", "00112233445566778899aabbccddeeff",
            "67bf50310292c39d1895ee3bf25c3ac2535ab2d2645950e4ade8ed0c9c8ec16802e3950e7be8c5dd813e97b2f90ff8f64637abb6898d92fd8a16d09be91ed861");
        data.Add("correct horse battery staple", "aabbccddeeff00112233445566778899aabbccddeeff0011223344556677",
            "d2fd9eaaeb30a40b27319938b6eb252daa3ebe5c18dde88265976824628120a905321e8df96d3e83acd265da23779cdec11490095d78b6004c84dcd3cdc3164e");
        data.Add("", "00",
            "74541df3613058baebbba670580898bbf9c6e5f50dd32f0b32ed468a4f25a4831c24e78f5e6f7dc5295b390103b95bac1d3c8fc67b5c091b6b7b82a17d6f9996");
        data.Add("p@ssw0rd!", "ffffffffffffffffffffffffffffffff",
            "67d39628cdda372f27c076fc32b15fde991c49544c659d9c4083175b1a6b0e39c06a21221798c282025252b43a28c38af07b7d9ab45fd029ac4f174986bc6e3b");
        return data;
    }

    [Theory]
    [MemberData(nameof(Vectors))]
    public void HashPassword_MatchesNodeScryptSync(string password, string salt, string expected)
    {
        Assert.Equal(expected, AuthStore.HashPassword(password, salt));
    }
}