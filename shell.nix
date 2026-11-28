{ pkgs ? import <nixpkgs> {} }:

pkgs.mkShell {
  name = "grupo2-datacenter-real";

  buildInputs = with pkgs; [
    nodejs
    ansible
    qemu_kvm
    xorriso
    openssh
    curl
    unzip
  ];
}
